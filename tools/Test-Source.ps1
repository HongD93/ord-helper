param()
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))

foreach ($project in @('source/ord-unit-probe/OrdUnitProbe.csproj', 'source/ord-unit-probe/desktop-host/OrdHelperDesktop.csproj')) {
    & dotnet build (Join-Path $root $project) -c Release --nologo -v minimal
    if ($LASTEXITCODE -ne 0) { throw "빌드 실패: $project" }
}

$web = Join-Path $root 'source/ord-unit-probe/wwwroot'
$scripts = @(Get-ChildItem -LiteralPath $web -File -Filter '*.js')
foreach ($script in $scripts) {
    & node --check $script.FullName
    if ($LASTEXITCODE -ne 0) { throw "JavaScript 문법 오류: $($script.Name)" }
}

$htmlCheck = 'const fs=require("node:fs"),vm=require("node:vm"),html=fs.readFileSync(process.argv[1],"utf8");let count=0;for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)){new vm.Script(match[1]);count++;}if(!count)throw Error("No inline scripts found");'
& node -e $htmlCheck (Join-Path $web 'index.html')
if ($LASTEXITCODE -ne 0) { throw 'HTML 스크립트 문법 오류' }

$regressionOutput = & node (Join-Path $root 'analysis/tests/nightmare-strategy-portable-regression.test.cjs') | Out-String
if ($LASTEXITCODE -ne 0) { throw "추천 회귀검사 실패`n$regressionOutput" }
$regression = $regressionOutput | ConvertFrom-Json
if ($regression.passed -ne $regression.total -or $regression.total -lt 1) { throw '추천 회귀검사 결과 불일치' }

& node (Join-Path $root 'analysis/tests/map-version-recommendation-regression.test.cjs')
if ($LASTEXITCODE -ne 0) { throw '맵 버전 변경 시 목록 분류 및 첫 조합 추천 검사 실패' }

$randomModuleChecks = 0
foreach ($testName in @('random-combat-reference', 'random-support-adaptation')) {
    $moduleOutput = & node (Join-Path $root ('source/ord-unit-probe/recommendation/' + $testName + '.test.js')) | Out-String
    if ($LASTEXITCODE -ne 0) { throw "$testName 검사 실패`n$moduleOutput" }
    $moduleResult = $moduleOutput | ConvertFrom-Json
    if ($moduleResult.passed -ne $moduleResult.total -or $moduleResult.total -lt 1) { throw "$testName 결과 불일치" }
    $randomModuleChecks += $moduleResult.passed
}

$roleOutput = & node (Join-Path $root 'source/ord-unit-probe/recommendation/role-advisor.test.js') | Out-String
if ($LASTEXITCODE -ne 0) { throw "역할 추천 검사 실패`n$roleOutput" }
$roleResult = $roleOutput | ConvertFrom-Json
if ($roleResult.passed -ne $roleResult.total -or $roleResult.total -lt 1) { throw '역할 추천 검사 결과 불일치' }

$materialOutput = & node (Join-Path $root 'source/ord-unit-probe/recommendation/owned-materials.test.js') | Out-String
if ($LASTEXITCODE -ne 0) { throw "먼저 얻어야 하는 재료 검사 실패`n$materialOutput" }
$materialResult = $materialOutput | ConvertFrom-Json
if ($materialResult.passed -ne $materialResult.total -or $materialResult.total -lt 1) { throw '먼저 얻어야 하는 재료 검사 결과 불일치' }

$stepCraftOutput = & node (Join-Path $root 'source/ord-unit-probe/recommendation/step-craft.test.js') | Out-String
if ($LASTEXITCODE -ne 0) { throw "조합 단계 검사 실패`n$stepCraftOutput" }
$stepCraftResult = $stepCraftOutput | ConvertFrom-Json
if ($stepCraftResult.passed -ne $stepCraftResult.total -or $stepCraftResult.total -lt 1) { throw '조합 단계 검사 결과 불일치' }

[pscustomobject]@{
    status = 'passed'
    projectBuilds = 2
    javaScriptSyntaxFiles = $scripts.Count
    htmlInlineSyntax = 'passed'
    syntheticRegressionChecks = $regression.passed
    mapVersionRecommendationChecks = 'passed'
    randomUnitRegressionChecks = $randomModuleChecks
    roleAdvisorChecks = $roleResult.passed
    ownedMaterialChecks = $materialResult.passed
    stepCraftChecks = $stepCraftResult.passed
    runtimeDataRequired = $false
    gameInputSent = $false
} | ConvertTo-Json
