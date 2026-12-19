# Clear Air Window

## Setup

Run the following command to create the DynamoDB tables:

```powershell
powershell -File scripts\create-tables.ps1
```

## Local setup

Copy .env.example to .env, then paste your OpenAQ key after OPENAQ_API_KEY=. Never commit .env. Deployed Lambda functions read OPENAQ_API_KEY from their AWS environment variables instead.