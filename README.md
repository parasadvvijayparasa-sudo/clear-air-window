# ci-template

## Setup

Run the following command to create the DynamoDB tables:

```powershell
powershell -File scripts\create-tables.ps1
```

## Local setup

Copy `.env.example` to `.env`, then paste your OpenAQ key after `OPENAQ_API_KEY=
