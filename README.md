# Clear Air Window

Clear Air Window helps a campus cricket captain choose a practice ground and time during winter smog. It compares the nearest air-quality station to each ground, shows PM2.5 and when each station last reported, and recommends a ground only when its reading is close and recent.

## AWS services used
- Amplify: hosts the web page
- API Gateway / Lambda Function URL: serves the comparison
- Lambda: fetches OpenAQ readings and compares grounds
- DynamoDB: stores grounds, stations, and readings
- EventBridge: runs the refresh every 10 minutes

## Setup
Run the following command to create the DynamoDB tables:

powershell -File scripts\create-tables.ps1

## Local setup
Copy .env.example to .env, then paste your OpenAQ key after OPENAQ_API_KEY=. Never commit .env. Deployed Lambda functions read OPENAQ_API_KEY from their AWS environment variables instead.