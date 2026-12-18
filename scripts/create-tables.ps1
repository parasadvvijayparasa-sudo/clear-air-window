$awsProfile = 'pdvvijay'
$awsRegion = 'ap-southeast-2'

function New-DynamoDbTableIfMissing {
    param(
        [Parameter(Mandatory)]
        [string]$TableName,

        [Parameter(Mandatory)]
        [string]$PartitionKey
    )

    Write-Host "Checking whether table '$TableName' exists..."
    $describeOutput = & aws dynamodb describe-table `
        --table-name $TableName `
        --profile $awsProfile `
        --region $awsRegion `
        --query 'Table.TableName' `
        --output text 2>&1
    $describeExitCode = $LASTEXITCODE

    if ($describeExitCode -eq 0) {
        Write-Host "Table '$TableName' already exists; skipping creation."
        return
    }

    $describeError = $describeOutput -join [Environment]::NewLine
    if ($describeError -notmatch 'ResourceNotFoundException') {
        throw "Failed to check table '$TableName': $describeError"
    }

    Write-Host "Table '$TableName' does not exist; creating it..."
    & aws dynamodb create-table `
        --table-name $TableName `
        --attribute-definitions "AttributeName=$PartitionKey,AttributeType=S" `
        --key-schema "AttributeName=$PartitionKey,KeyType=HASH" `
        --billing-mode PAY_PER_REQUEST `
        --profile $awsProfile `
        --region $awsRegion `
        --query 'TableDescription.TableName' `
        --output text
    $createExitCode = $LASTEXITCODE

    if ($createExitCode -ne 0) {
        throw "Failed to create table '$TableName' (AWS CLI exit code $createExitCode)."
    }

    Write-Host "Table '$TableName' created successfully."
}

New-DynamoDbTableIfMissing -TableName 'Grounds' -PartitionKey 'groundId'
New-DynamoDbTableIfMissing -TableName 'Stations' -PartitionKey 'stationId'
