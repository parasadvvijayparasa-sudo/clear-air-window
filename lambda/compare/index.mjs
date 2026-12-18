import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';

const MAX_DISTANCE_KM = 5;
const MAX_AGE_MINUTES = 60;
const EARTH_RADIUS_KM = 6371;
const GROUNDS_TABLE = process.env.GROUNDS_TABLE || 'Grounds';
const STATIONS_TABLE = process.env.STATIONS_TABLE || 'Stations';

const dynamoDb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

function isValidLocation(location) {
  return Number.isFinite(location?.latitude)
    && location.latitude >= -90
    && location.latitude <= 90
    && Number.isFinite(location?.longitude)
    && location.longitude >= -180
    && location.longitude <= 180;
}

function haversineDistanceKm(pointA, pointB) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDifference = toRadians(pointB.latitude - pointA.latitude);
  const longitudeDifference = toRadians(pointB.longitude - pointA.longitude);
  const latitudeA = toRadians(pointA.latitude);
  const latitudeB = toRadians(pointB.latitude);
  const haversine = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(latitudeA) * Math.cos(latitudeB) * Math.sin(longitudeDifference / 2) ** 2;

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

async function getAllStations() {
  const stations = [];
  let ExclusiveStartKey;

  do {
    const response = await dynamoDb.send(new ScanCommand({
      TableName: STATIONS_TABLE,
      ExclusiveStartKey,
    }));
    stations.push(...(response.Items ?? []));
    ExclusiveStartKey = response.LastEvaluatedKey;
  } while (ExclusiveStartKey);

  return stations;
}

function noDataResult(groundId, ground, issues) {
  return {
    groundName: ground?.name ?? groundId,
    stationName: null,
    aqi: null,
    distanceKm: null,
    ageMinutes: null,
    reliable: false,
    issues,
    status: 'no-data',
  };
}

function compareResults(a, b) {
  const aRank = a.status === 'reliable' ? 0 : a.status === 'low confidence' ? 1 : 2;
  const bRank = b.status === 'reliable' ? 0 : b.status === 'low confidence' ? 1 : 2;

  if (aRank !== bRank) return aRank - bRank;
  if (a.aqi !== null && b.aqi !== null && a.aqi !== b.aqi) return a.aqi - b.aqi;
  return a.inputOrder - b.inputOrder;
}

export async function handler(event) {
  const groundsParameter = event?.queryStringParameters?.grounds;
  const groundIds = typeof groundsParameter === 'string'
    ? groundsParameter.split(',').map((groundId) => groundId.trim())
    : [];

  if (groundIds.length !== 2 || groundIds.some((groundId) => groundId.length === 0)) {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'The grounds parameter must contain exactly two ground IDs.' }),
    };
  }

  const [groundResponses, stations] = await Promise.all([
    Promise.all(groundIds.map((groundId) => dynamoDb.send(new GetCommand({
      TableName: GROUNDS_TABLE,
      Key: { groundId },
    })))),
    getAllStations(),
  ]);
  const now = Date.now();
  const results = groundIds.map((groundId, inputOrder) => {
    const ground = groundResponses[inputOrder].Item;
    if (!ground) {
      return { ...noDataResult(groundId, null, ['Ground not found']), inputOrder };
    }
    if (!isValidLocation(ground)) {
      return { ...noDataResult(groundId, ground, ['Ground location unavailable']), inputOrder };
    }

    const nearestStation = stations
      .filter((station) => Number.isFinite(station.aqi) && isValidLocation(station))
      .map((station) => ({
        station,
        distance: haversineDistanceKm(ground, station),
      }))
      .sort((a, b) => a.distance - b.distance)[0];

    if (!nearestStation) {
      return { ...noDataResult(groundId, ground, ['No station with an AQI value']), inputOrder };
    }

    const { station, distance } = nearestStation;
    const updatedAt = station.lastUpdated ? new Date(station.lastUpdated).getTime() : Number.NaN;
    const age = Number.isFinite(updatedAt) ? Math.max(0, (now - updatedAt) / 60000) : null;
    const issues = [];

    if (distance > MAX_DISTANCE_KM) issues.push('More than 5 km from the ground');
    if (age === null) {
      issues.push('Missing or invalid update time');
    } else if (age > MAX_AGE_MINUTES) {
      issues.push('Reading is more than 60 minutes old');
    }

    const reliable = issues.length === 0;
    const result = {
      groundName: ground.name ?? groundId,
      stationName: station.name ?? station.stationId ?? null,
      aqi: station.aqi,
      distanceKm: Math.round(distance * 10) / 10,
      ageMinutes: age === null ? null : Math.round(age * 10) / 10,
      reliable,
      issues,
      status: reliable ? 'reliable' : 'low confidence',
    };
    if (station.pm25 !== undefined && station.pm25 !== null) result.pm25 = station.pm25;

    return { ...result, inputOrder };
  });

  const rankedResults = results.sort(compareResults);
  const recommended = rankedResults.find((result) => result.reliable);
  const grounds = rankedResults.map(({ inputOrder, ...result }) => result);

  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grounds,
      recommendedGroundName: recommended?.groundName ?? null,
    }),
  };
}

const selfCheckDistance = haversineDistanceKm(
  { latitude: 0, longitude: 0 },
  { latitude: 0, longitude: 1 },
);
const selfCheckPassed = Math.abs(selfCheckDistance - 111.2) <= 0.1;
console.info(`Haversine self-check ${selfCheckPassed ? 'passed' : 'failed'}: ${selfCheckDistance.toFixed(3)} km`);
