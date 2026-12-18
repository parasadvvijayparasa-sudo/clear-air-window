import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

const tableName = process.env.TABLE_NAME || 'Stations';
const apiKey = process.env.OPENAQ_API_KEY;
const dynamoDb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

function measurementTimestamp(measurement) {
  const timestamp = measurement.datetime?.utc ?? measurement.datetime?.local;
  if (!timestamp) return null;

  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? null : date;
}

function measurementType(measurement) {
  const name = String(
    measurement.parameter?.name ?? measurement.parameter?.displayName ?? measurement.parameter ?? '',
  ).toLowerCase().replace(/[^a-z0-9]/g, '');

  if (name.includes('aqi')) return 'aqi';
  if (name === 'pm25') return 'pm25';
  return null;
}

function latestMeasurement(results, type) {
  return results
    .filter((measurement) => (
      measurementType(measurement) === type
      && typeof measurement.value === 'number'
      && Number.isFinite(measurement.value)
      && measurementTimestamp(measurement)
    ))
    .sort((a, b) => measurementTimestamp(b) - measurementTimestamp(a))[0];
}

async function getStations() {
  const stations = [];
  let ExclusiveStartKey;

  do {
    const response = await dynamoDb.send(new ScanCommand({
      TableName: tableName,
      ExclusiveStartKey,
    }));
    stations.push(...(response.Items ?? []));
    ExclusiveStartKey = response.LastEvaluatedKey;
  } while (ExclusiveStartKey);

  return stations;
}

async function updateStation(stationId, updates) {
  const fields = Object.keys(updates);
  const names = Object.fromEntries(fields.map((field) => [`#${field}`, field]));
  const values = Object.fromEntries(fields.map((field) => [`:${field}`, updates[field]]));
  const setExpression = fields.map((field) => `#${field} = :${field}`).join(', ');

  await dynamoDb.send(new UpdateCommand({
    TableName: tableName,
    Key: { stationId },
    UpdateExpression: `SET ${setExpression}`,
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: values,
  }));
}

export async function handler() {
  if (!apiKey) {
    throw new Error('OPENAQ_API_KEY must be configured');
  }

  const stations = await getStations();
  const updatedStations = await Promise.all(stations.map(async (station) => {
    const stationId = station.locationId ?? station.stationId;
    if (stationId === undefined || stationId === null || String(stationId).trim() === '') {
      console.warn('Skipping station without a stationId or locationId');
      return false;
    }

    try {
      // check OpenAQ v3 endpoint docs if this fails
      const response = await fetch(
        `https://api.openaq.org/v3/locations/${encodeURIComponent(String(stationId))}/latest`,
        { headers: { 'X-API-Key': apiKey } },
      );
      if (!response.ok) {
        throw new Error(`OpenAQ returned HTTP ${response.status}`);
      }

      const { results = [] } = await response.json();
      const aqiReading = latestMeasurement(results, 'aqi');
      const pm25Reading = latestMeasurement(results, 'pm25');
      const primaryReading = aqiReading ?? pm25Reading;

      if (!primaryReading) {
        console.info(`No AQI or PM2.5 reading for station ${stationId}; skipping`);
        return false;
      }

      const updates = {
        lastUpdated: measurementTimestamp(primaryReading).toISOString(),
      };
      if (aqiReading) updates.aqi = aqiReading.value;
      if (pm25Reading) updates.pm25 = pm25Reading.value;

      await updateStation(String(stationId), updates);
      return true;
    } catch (error) {
      console.error(`Failed to ingest readings for station ${stationId}:`, error);
      return false;
    }
  }));
  const updated = updatedStations.filter(Boolean).length;

  return { processed: stations.length, updated };
}
