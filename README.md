# ci-template

## Setup

Run the following command to create the DynamoDB tables:

```powershell
powershell -File scripts\create-tables.ps1
```

## Local setup

Copy `.env.example` to `.env`, then paste your OpenAQ key after `OPENAQ_API_KEY=`. Never commit `.env`; it is ignored by Git. Deployed Lambda functions need `OPENAQ_API_KEY` set in the AWS Lambda environment variables instead.
