// Printable one-page farm report: what a bank or KCC officer asks for —
// land under each crop, expected output and income, input plan, insurance.
import { cropByName } from "./crops";
import { cost, fertiliserSchedule } from "./fertilizer";
import { addDays, parseIsoDate, rupees, shortDate } from "./format";
import { stateName } from "./geo";
import { policyFor } from "./insurance";
import { formatArea, fromAcres, LAND_UNITS } from "./land";
import type { FarmProfile, Settings } from "./store";
import type { ScanResult } from "./vision";

const esc = (text: string) => text.replace(/[&<>"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]!);

export function farmReportHtml({ profile, settings, scans }: { profile: FarmProfile; settings: Settings; scans: ScanResult[] }) {
  const unit = LAND_UNITS.find((entry) => entry.unit === settings.landUnit)!;
  const area = (acres: number) => `${formatArea(acres)} acre${settings.landUnit === "acre" ? "" : ` (${formatArea(fromAcres(acres, settings.landUnit, profile.stateCode))} ${unit.en.toLowerCase()})`}`;
  const rows = profile.crops.map((farmCrop) => {
    const crop = cropByName(farmCrop.name);
    const sowing = parseIsoDate(farmCrop.sowing);
    const output = crop.baseYield * farmCrop.acres;
    const fertiliser = fertiliserSchedule(crop, farmCrop.acres, profile.npk).flatMap((dose) => dose.products).reduce((sum, item) => sum + cost(item.product, item.kg), 0);
    const policy = policyFor(farmCrop.name, farmCrop.acres, farmCrop.sowing);
    return { farmCrop, crop, sowing, harvest: addDays(sowing, crop.duration), output, income: output * crop.price, fertiliser, policy };
  });
  const totalIncome = rows.reduce((sum, row) => sum + row.income, 0);
  const totalAcres = profile.crops.reduce((sum, crop) => sum + crop.acres, 0);
  const recentScans = scans.slice(0, 5);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Kisaan Sathi farm report · ${esc(profile.name)}</title>
<style>
  body { font: 13px/1.5 system-ui, "Noto Sans Devanagari", sans-serif; color: #1b1b1b; margin: 32px; }
  h1 { font-size: 22px; margin: 0; } h2 { font-size: 15px; margin: 24px 0 8px; border-bottom: 2px solid #ec7b5c; padding-bottom: 4px; }
  table { width: 100%; border-collapse: collapse; } th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #ddd; vertical-align: top; }
  th { background: #f6f2ee; font-size: 11px; text-transform: uppercase; letter-spacing: .03em; }
  .meta { color: #555; } .total td { font-weight: 700; } .note { color: #666; font-size: 11px; margin-top: 18px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  @media print { body { margin: 12mm; } button { display: none; } }
</style></head><body>
<div class="head"><div><h1>Farm report — ${esc(profile.name)}</h1>
<p class="meta">${esc(profile.district)}, ${esc(stateName(profile.stateCode))}${profile.gps ? ` · GPS ${profile.gps.lat.toFixed(4)}, ${profile.gps.lon.toFixed(4)}` : ""}<br>
Soil: ${esc(profile.soil)} · Irrigation: ${esc(profile.method)} · Total area: ${area(totalAcres)}</p></div>
<p class="meta">Prepared ${shortDate(new Date())} ${new Date().getFullYear()}<br>by Kisaan Sathi</p></div>
<h2>Crops and expected income</h2>
<table><thead><tr><th>Crop</th><th>Area</th><th>Sown</th><th>Harvest ≈</th><th>Expected output</th><th>Expected income</th></tr></thead><tbody>
${rows.map((row) => `<tr><td>${esc(row.crop.name)}<br><span class="meta">${esc(row.crop.variety)}</span></td><td>${area(row.farmCrop.acres)}</td><td>${shortDate(row.sowing)}</td><td>${shortDate(row.harvest)}</td><td>${row.output.toFixed(1)} q</td><td>${rupees(row.income)}</td></tr>`).join("")}
<tr class="total"><td colspan="5">Total expected gross income</td><td>${rupees(totalIncome)}</td></tr></tbody></table>
<h2>Input plan and crop insurance (PMFBY)</h2>
<table><thead><tr><th>Crop</th><th>Fertiliser cost (MRP)</th><th>Season</th><th>Sum insured ≈</th><th>Farmer premium</th></tr></thead><tbody>
${rows.map((row) => `<tr><td>${esc(row.crop.name)}</td><td>${rupees(row.fertiliser)}</td><td>${row.policy.season}</td><td>${rupees(row.policy.sumInsured)}</td><td>${rupees(row.policy.farmerPremium)}</td></tr>`).join("")}
</tbody></table>
${recentScans.length ? `<h2>Recent crop health checks</h2><table><thead><tr><th>Date</th><th>Crop</th><th>Finding</th><th>Severity</th></tr></thead><tbody>
${recentScans.map((scan) => `<tr><td>${shortDate(new Date(scan.time))}</td><td>${esc(scan.crop)}</td><td>${esc(scan.title)}</td><td>${scan.severity}</td></tr>`).join("")}</tbody></table>` : ""}
<p class="note">Expected output uses typical yields under good management and reference prices (MSP where announced). Sum insured is an estimate of the district scale of finance; confirm on pmfby.gov.in. This report is a planning aid prepared from the farmer's own entries, not a land or revenue record.</p>
<p><button onclick="print()">Print / Save as PDF</button></p>
</body></html>`;
}

export function printFarmReport(input: Parameters<typeof farmReportHtml>[0]) {
  const html = farmReportHtml(input);
  const popup = window.open("", "_blank");
  if (!popup) {
    // Pop-ups blocked: fall back to a downloadable file.
    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: "kisaansathi-farm-report.html" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return;
  }
  popup.document.write(html);
  popup.document.close();
  popup.focus();
  setTimeout(() => popup.print(), 400);
}
