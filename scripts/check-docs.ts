import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const testDatabaseName = "test-docs.db";
const testDatabasePath = resolve(root, testDatabaseName);
const databaseUrl = `file:./${testDatabaseName}`;
const workerMode = process.argv[2] === "--worker";

function runNode(args: string[], env: NodeJS.ProcessEnv) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env,
    stdio: "inherit"
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function removeTestDatabase() {
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    rmSync(`${testDatabasePath}${suffix}`, { force: true });
  }
}

function countTests(file: string) {
  const source = readFileSync(resolve(root, file), "utf8");
  return [...source.matchAll(/\btest\s*\(/g)].length;
}

function requireText(source: string, expected: string, label: string) {
  assert.ok(source.includes(expected), `${label} is missing or has a stale number: ${expected}`);
}

function numericMatches(source: string, expression: RegExp) {
  return [...source.matchAll(expression)].map((match) => Number(match[1].replaceAll(",", "")));
}

function matchesAllowed(value: number, allowed: number[]) {
  return allowed.some((candidate) => Math.abs(candidate - value) < 0.000001);
}

function withoutResearchContext(source: string) {
  return source.replace(/^## Research context\r?\n[\s\S]*?(?=^## |(?![\s\S]))/m, "");
}

async function verifyDocuments() {
  assert.equal(process.env.DATABASE_URL, databaseUrl, "docs check must use its isolated test database");
  const [{ prisma }, { seedDemoData }, { calculateImpactMetrics }, projectInfo] = await Promise.all([
    import("../lib/db"),
    import("../prisma/seed"),
    import("../lib/metrics"),
    import("../lib/project-info")
  ]);
  const model = JSON.parse(readFileSync(resolve(root, "lib/model.json"), "utf8")) as {
    heldOutRows: number;
    metadata: {
      heldOutAccuracy: number;
      majorityClassBaselineAccuracy: number;
      heldOutRows: number;
      datasetDescription: string;
    };
  };

  try {
    await seedDemoData();
    const [organizations, listings, claims] = await Promise.all([
      prisma.organization.count(),
      prisma.listing.findMany({ select: { status: true, quantityKg: true, createdAt: true } }),
      prisma.claim.findMany({
        select: {
          claimedAt: true,
          pickedUpAt: true,
          listing: { select: { status: true, quantityKg: true, createdAt: true } }
        }
      })
    ]);
    const statusCounts = new Map<string, number>();
    for (const listing of listings) {
      statusCounts.set(listing.status, (statusCounts.get(listing.status) ?? 0) + 1);
    }
    const metrics = calculateImpactMetrics(listings, claims, new Date());
    const readme = readFileSync(resolve(root, "README.md"), "utf8");
    const facts = readFileSync(resolve(root, "docs/SUBMISSION_FACTS.md"), "utf8");
    const research = readFileSync(resolve(root, "docs/RESEARCH_CONTEXT.md"), "utf8");
    const aboutSource = readFileSync(resolve(root, "app/about/page.tsx"), "utf8");
    const aboutCopy = [
      ...projectInfo.METRICS,
      ...projectInfo.LIMITS,
      projectInfo.AI_DISCLOSURE,
      aboutSource
    ].join("\n");

    requireText(readme, `${organizations} sample organizations`, "README organization count");
    requireText(readme, `${listings.length} sample listings`, "README listing count");
    requireText(readme, `with ${claims.length} claims`, "README claim count");
    requireText(facts, `${organizations} organizations, ${listings.length} listings, and ${claims.length} claims`, "submission seed counts");

    const researchFacts = [
      "surveyed 57 U.S. university foodservice representatives, one respondent from each of 57 universities",
      "data collected September 2019–February 2020",
      "Musicus, Aviva A.; Amsler Challamel, Ghislaine C.; McKenzie, Robert; Rimm, Eric B.; and Blondin, Stacy A. (2022)",
      "Food Waste Management Practices and Barriers to Progress in U.S. University Foodservice",
      "International Journal of Environmental Research and Public Health",
      "10.3390/ijerph19116512",
      "Kukreja, Paras, and Pawan Kumar (2026)",
      "FoodConnect: A Smart Web Platform for Connecting Food Donors and NGOs to Reduce Institutional Food Waste",
      "Innovation and Integrative Research Center Journal",
      "volume 4, issue 5, May 2026, pages 525–533",
      "www.iircj.org",
      "The supplied file named as a ReFED DOCX contains readable plain text but is not a valid DOCX package. It was not used or cited as a source."
    ];
    for (const expected of researchFacts) {
      requireText(research, expected, "research source facts/citation");
    }
    const readmeResearch = readme.match(/## Research context\r?\n([\s\S]*?)(?=\r?\n## )/)?.[1];
    assert.ok(readmeResearch, "README research context section is missing");
    const readmeCitationFacts = [
      "Musicus et al. (2022)",
      "Food Waste Management Practices and Barriers to Progress in U.S. University Foodservice",
      "International Journal of Environmental Research and Public Health",
      "10.3390/ijerph19116512",
      "Kukreja and Kumar (2026)",
      "FoodConnect: A Smart Web Platform for Connecting Food Donors and NGOs to Reduce Institutional Food Waste",
      "Innovation and Integrative Research Center Journal",
      "4(5), 525–533",
      "www.iircj.org",
      "docs/RESEARCH_CONTEXT.md"
    ];
    for (const expected of readmeCitationFacts) {
      requireText(readmeResearch, expected, "README research citation");
    }
    assert.ok(!readmeResearch.includes(".pdf") && !research.includes(".pdf"), "research documentation must not depend on local PDFs");
    function checkResearchFigures(document: string, label: string) {
      assert.ok(document.includes("57 U.S. university foodservice representatives"), `${label} is missing the survey sample size`);
      const reportedBarriers = document.match(/(?:food-donation barriers|barriers to food donation): ([^.]+)\./)?.[1];
      assert.ok(reportedBarriers, `${label} is missing its barrier figure summary`);
      assert.deepEqual(
        numericMatches(reportedBarriers, /(\d+(?:\.\d+)?)%/g),
        [44, 30, 26, 21],
        `${label} barrier percentages differ from the cited survey values`
      );
    }
    checkResearchFigures(readmeResearch, "README research section");
    checkResearchFigures(research, "research notes");
    const ignoreRules = readFileSync(resolve(root, ".gitignore"), "utf8");
    for (const filename of [
      "Peer-Reviewed Study on University Cafeteria Donation Barriers (PubMed Central  NIH).pdf",
      "43. A Smart Web Platform for Connecting Food Donors and NGOs to Reduce Institutional Food Waste.pdf",
      "Industry Analysis on Fragmented Food Rescue Coordination (ReFED).docx"
    ]) {
      requireText(ignoreRules, `/${filename}`, ".gitignore research attachment rule");
    }
    for (const [file, label] of [
      ["docs/submissions/arbiter.md", "Arbiter submission"],
      ["docs/submissions/buildathon.md", "Buildathon submission"],
      ["docs/submissions/genhacks.md", "Genhacks submission"]
    ] as const) {
      const submission = readFileSync(resolve(root, file), "utf8");
      requireText(submission, "57 U.S. university foodservice representatives", `${label} research sample size`);
      requireText(submission, "2026", `${label} related-work year`);
      requireText(submission, "RESEARCH_CONTEXT.md", `${label} research citation link`);
    }

    const statusSummary = `${statusCounts.get("PICKED_UP") ?? 0} \`PICKED_UP\`, ${statusCounts.get("CLAIMED") ?? 0} \`CLAIMED\`, ${statusCounts.get("OPEN") ?? 0} \`OPEN\`, ${statusCounts.get("EXPIRED") ?? 0} \`EXPIRED\`, and ${statusCounts.get("UNCOLLECTED") ?? 0} \`UNCOLLECTED\``;
    requireText(readme, statusSummary, "README status counts");
    requireText(facts, statusSummary, "submission status counts");

    const packageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
      scripts: { test: string };
    };
    const pureTestFiles = packageJson.scripts.test.match(/tests\/[\w.-]+\.test\.ts/g) ?? [];
    const pureTestCount = pureTestFiles.reduce((total, file) => total + countTests(file), 0);
    const databaseTestCount = countTests("tests/services.test.ts");
    requireText(readme, `run ${pureTestCount} pure Node tests`, "README pure-test count");
    requireText(readme, `run ${databaseTestCount} database service tests`, "README database-test count");
    requireText(facts, `Pure Node test suite: ${pureTestCount} tests`, "submission pure-test count");
    requireText(facts, `Isolated Prisma service test suite: ${databaseTestCount} tests`, "submission database-test count");

    const datasetRowsMatch = model.metadata.datasetDescription.match(/([\d,]+) generated sample rows/);
    assert.ok(datasetRowsMatch, "model metadata has no generated dataset row count");
    const datasetRows = Number(datasetRowsMatch[1].replaceAll(",", ""));
    const heldOutRows = model.metadata.heldOutRows;
    const formatPercent = (value: number) => `${(value * 100).toFixed(2)}%`;
    for (const [document, label] of [[readme, "README"], [facts, "submission facts"]] as const) {
      requireText(document, `${datasetRows.toLocaleString("en-US")} generated rows`, `${label} model row count`);
      requireText(document, formatPercent(model.metadata.heldOutAccuracy), `${label} held-out accuracy`);
      requireText(document, formatPercent(model.metadata.majorityClassBaselineAccuracy), `${label} majority baseline`);
    }
    requireText(facts, `${heldOutRows}-row held-out set`, "submission held-out row count");

    const metricCopy = [withoutResearchContext(readme), withoutResearchContext(facts), aboutCopy].join("\n");
    const kgValues = numericMatches(metricCopy, /(\d[\d,]*(?:\.\d+)?)\s*kg\b/gi);
    const calculatedKg = [
      projectInfo.MEAL_KG,
      0.1,
      500,
      metrics.pickedUpKg,
      metrics.kgWithFinalOutcome,
      metrics.claimedKg,
      metrics.uncollectedKg,
      metrics.mealsEquivalent,
      ...metrics.pickedUpByDay.map((day) => day.quantityKg)
    ];
    for (const value of kgValues) {
      assert.ok(matchesAllowed(value, calculatedKg), `undocumented kg value: ${value}`);
    }

    const percentageValues = numericMatches(metricCopy, /(\d+(?:\.\d+)?)\s*%/g);
    const calculatedPercentages = [
      model.metadata.heldOutAccuracy * 100,
      model.metadata.majorityClassBaselineAccuracy * 100,
      ...(metrics.rescueRate === null ? [] : [metrics.rescueRate * 100]),
      ...(metrics.claimRate === null ? [] : [metrics.claimRate * 100])
    ].flatMap((value) => [value, Number(value.toFixed(2))]);
    for (const value of percentageValues) {
      assert.ok(matchesAllowed(value, calculatedPercentages), `undocumented percentage value: ${value}%`);
    }

    const mealText = `${projectInfo.MEAL_KG} kg`;
    requireText(readme, mealText, "README meal assumption");
    requireText(facts, mealText, "submission meal assumption");
    assert.ok(aboutCopy.includes(mealText), "About page meal assumption does not match project info");

    console.log(`Docs numbers verified against ${organizations} sample organizations, ${listings.length} listings, ${claims.length} claims.`);
    console.log(`Seed metrics: ${metrics.pickedUpKg} kg picked up; ${metrics.kgWithFinalOutcome} kg with a final outcome; ${metrics.claimedKg} kg claimed awaiting pickup; ${metrics.uncollectedKg} kg uncollected; rescue rate ${metrics.rescueRate === null ? "unavailable" : formatPercent(metrics.rescueRate)}; claim rate ${metrics.claimRate === null ? "unavailable" : formatPercent(metrics.claimRate)}.`);
    console.log(`Test counts: ${pureTestCount} pure and ${databaseTestCount} database; model: ${datasetRows} rows, ${heldOutRows} held out, ${formatPercent(model.metadata.heldOutAccuracy)} accuracy vs ${formatPercent(model.metadata.majorityClassBaselineAccuracy)} baseline.`);
    console.log("Research checks: both documents contain checked survey figures and citations; no local PDF is required; attachment ignore rules are present.");
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  if (workerMode) {
    await verifyDocuments();
  } else {
    assert.ok(testDatabaseName.includes("test"), "test database path must contain 'test'");
    removeTestDatabase();
    const env = { ...process.env, DATABASE_URL: databaseUrl };
    try {
      runNode(["--import", "tsx", "scripts/apply-schema.ts"], env);
      runNode(["--import", "tsx", "scripts/check-docs.ts", "--worker"], env);
    } finally {
      removeTestDatabase();
    }
  }
}

void main().catch((error: unknown) => {
  console.error("Documentation number check failed:", error);
  process.exitCode = 1;
});
