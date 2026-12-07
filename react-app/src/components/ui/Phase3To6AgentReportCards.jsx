import {
  FileCheck2,
  Recycle,
  Award,
  BarChart3,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import Card from './Card';
import Badge from './Badge';

export function VerificationAgentReportCard({ report }) {
  if (!report) return null;

  const badgeVariant =
    report.verificationClassification === 'ALREADY_VERIFIED' ||
    report.verificationClassification === 'READY_FOR_HUMAN_REVIEW'
      ? 'success'
      : report.verificationClassification === 'HIGH_RISK'
        ? 'danger'
        : 'warning';

  const wc = report.weightComparison || {};

  return (
    <Card className="p-5 sm:p-6 space-y-4 border-2 border-[#087F8C]/25 dark:border-[#54D6BE]/25">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2EAE9] dark:border-[#30464C]">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-[#087F8C]/10 dark:bg-[#54D6BE]/10 text-[#087F8C] dark:text-[#54D6BE]">
            <FileCheck2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#123F46] dark:text-[#EAF3F3]">
              Verification Agent — Collection &amp; Handover Evidence Report
            </h3>
            <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
              {report.requestCode
                ? `Pickup ${report.requestCode} · Collection Status: ${report.collectionVerificationStatus || 'N/A'}`
                : 'Deterministic Evidence & Weight Discrepancy Audit'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={badgeVariant}>
            {report.verificationClassification || 'EVALUATED'}
          </Badge>
          <Badge variant="neutral">
            Risk: {report.riskLevel || 'UNKNOWN'}
          </Badge>
        </div>
      </div>

      {report.recordFound ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">Citizen Estimated</p>
              <p className="text-base font-bold font-mono text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                {wc.estimatedWeightKg ?? '—'} kg
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">Partner Collected</p>
              <p className="text-base font-bold font-mono text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                {wc.actualCollectedWeightKg ?? '—'} kg
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">Partner Delivered</p>
              <p className="text-base font-bold font-mono text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                {wc.partnerDeliveredWeightKg ?? '—'} kg
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">Recycler Received</p>
              <p className="text-base font-bold font-mono text-[#087F8C] dark:text-[#54D6BE] mt-0.5">
                {wc.recyclerReceivedWeightKg ?? '—'} kg
              </p>
            </div>
          </div>

          {Array.isArray(report.evidenceChecklist) && report.evidenceChecklist.length > 0 && (
            <div className="space-y-2 text-xs">
              <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Chain-of-Custody Evidence Checklist
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {report.evidenceChecklist.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-white dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] flex items-start gap-2"
                  >
                    {item.present ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        {item.item}
                      </p>
                      <p className="text-[11px] text-[#25343A]/75 dark:text-[#A9BEC0] mt-0.5">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(report.discrepancies) && report.discrepancies.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-1.5 text-xs">
              <p className="font-semibold text-amber-900 dark:text-amber-300">
                Detected Weight &amp; Device Discrepancies ({report.discrepancies.length})
              </p>
              <ul className="list-disc list-inside space-y-1 text-amber-950 dark:text-amber-100">
                {report.discrepancies.map((d, idx) => (
                  <li key={idx}>
                    <span className="font-mono font-semibold">[{d.severity}]</span> {d.description}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {Array.isArray(report.suspiciousSignals) && report.suspiciousSignals.length > 0 && (
            <div className="p-3.5 rounded-xl bg-red-50/80 dark:bg-red-950/30 border border-red-200 dark:border-red-800/60 space-y-1.5 text-xs">
              <p className="font-semibold text-red-900 dark:text-red-300">
                High-Risk Signals ({report.suspiciousSignals.length})
              </p>
              <ul className="list-disc list-inside space-y-1 text-red-950 dark:text-red-100">
                {report.suspiciousSignals.map((s, idx) => (
                  <li key={idx}>
                    <span className="font-mono font-semibold">[{s.code}]</span> {s.description}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] text-xs space-y-1">
            <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              Recommended Administrator Action: {report.recommendedAction}
            </p>
            <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
              {report.honestyNotice}
            </p>
          </div>
        </>
      ) : (
        <p className="text-xs text-[#25343A]/80 dark:text-[#A9BEC0]">
          {report.recommendedAction}
        </p>
      )}
    </Card>
  );
}

export function RecyclingAgentReportCard({ report }) {
  if (!report) return null;

  const calc = report.calculations || {};
  const badgeVariant =
    report.readinessStatus === 'ALREADY_VERIFIED' ||
    report.readinessStatus === 'READY_FOR_ADMIN_VERIFICATION'
      ? 'success'
      : report.riskLevel === 'HIGH'
        ? 'danger'
        : 'warning';

  return (
    <Card className="p-5 sm:p-6 space-y-4 border-2 border-[#087F8C]/25 dark:border-[#54D6BE]/25">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2EAE9] dark:border-[#30464C]">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-[#087F8C]/10 dark:bg-[#54D6BE]/10 text-[#087F8C] dark:text-[#54D6BE]">
            <Recycle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#123F46] dark:text-[#EAF3F3]">
              Recycling Agent — Mass Balance &amp; Yield Report
            </h3>
            <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
              {report.batchCode
                ? `Batch ${report.batchCode} (${report.currentBatchStatus || 'DRAFT'})`
                : 'Deterministic Mass-Balance Evaluation'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={badgeVariant}>{report.readinessStatus || 'EVALUATED'}</Badge>
          <Badge variant={calc.isMassBalanced ? 'teal' : 'warning'}>
            {calc.isMassBalanced ? 'Mass Balanced (Input = Output)' : 'Mass Balance Incomplete'}
          </Badge>
        </div>
      </div>

      {report.batchFound ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">Input Weight</p>
              <p className="text-base font-bold font-mono text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                {calc.totalInputWeightKg ?? 0} kg
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">Recovered Output</p>
              <p className="text-base font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">
                {calc.recoveredWeightKg ?? 0} kg ({calc.recoveryPercentage ?? 0}%)
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">Residue Weight</p>
              <p className="text-base font-bold font-mono text-amber-700 dark:text-amber-300 mt-0.5">
                {calc.residueWeightKg ?? 0} kg ({calc.residuePercentage ?? 0}%)
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">Unaccounted Balance</p>
              <p className="text-base font-bold font-mono text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                {calc.unaccountedBalanceKg ?? 0} kg
              </p>
            </div>
          </div>

          {Array.isArray(report.issues) && report.issues.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-1.5 text-xs">
              <p className="font-semibold text-amber-900 dark:text-amber-300">
                Detected Mass-Balance &amp; Readiness Issues ({report.issues.length})
              </p>
              <ul className="list-disc list-inside space-y-1 text-amber-950 dark:text-amber-100">
                {report.issues.map((issue, idx) => (
                  <li key={idx}>
                    <span className="font-mono font-semibold">[{issue.severity}]</span>{' '}
                    {issue.description}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {Array.isArray(report.recommendations) && report.recommendations.length > 0 && (
            <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] text-xs space-y-1">
              <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Advisory Recommendations
              </p>
              <ul className="list-disc list-inside space-y-1 text-[#25343A]/85 dark:text-[#A9BEC0]">
                {report.recommendations.map((rec, idx) => (
                  <li key={idx}>{rec}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <p className="text-xs text-[#25343A]/80 dark:text-[#A9BEC0]">
          {report.recommendations?.[0] || 'No batch record found.'}
        </p>
      )}
    </Card>
  );
}

export function EprComplianceAgentReportCard({ report }) {
  if (!report) return null;

  const badgeVariant =
    report.eligibilityDecision === 'ELIGIBLE_FOR_ADMIN_ISSUANCE'
      ? 'success'
      : report.eligibilityDecision === 'ALREADY_ISSUED'
        ? 'teal'
        : 'warning';

  const vwb = report.verifiedWeightBasis || {};
  const preview = report.proposedCreditPreview || {};
  const ledger = report.existingLedgerSummary || {};

  return (
    <Card className="p-5 sm:p-6 space-y-4 border-2 border-[#087F8C]/25 dark:border-[#54D6BE]/25">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2EAE9] dark:border-[#30464C]">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-[#087F8C]/10 dark:bg-[#54D6BE]/10 text-[#087F8C] dark:text-[#54D6BE]">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#123F46] dark:text-[#EAF3F3]">
              EPR Compliance Agent — Credit Eligibility &amp; Ledger Audit
            </h3>
            <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
              {report.batchCode
                ? `Batch ${report.batchCode} · Beneficiary: ${report.beneficiaryOrganization || 'N/A'}`
                : 'Extended Producer Responsibility Compliance Audit'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={badgeVariant}>{report.eligibilityDecision || 'AUDITED'}</Badge>
          <Badge variant="neutral">Admin Approval Required</Badge>
        </div>
      </div>

      {report.found ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">
                Verified Recycled Weight Basis
              </p>
              <p className="text-base font-bold font-mono text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                {vwb.verifiedRecycledWeightKg ?? '—'} kg
              </p>
              <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
                {vwb.linkedCollectionCount ?? 0} verified collection(s) ({vwb.recoveryPercentage ?? '—'}% recovery)
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">
                Proposed Credit Preview (Advisory)
              </p>
              <p className="text-base font-bold font-mono text-[#087F8C] dark:text-[#54D6BE] mt-0.5">
                {preview.proposedCreditAmount ?? '—'} credits
              </p>
              <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
                Factor: {preview.conversionFactorUsed ?? 1} credit/kg
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">Existing Ledger Balance</p>
              <p className="text-base font-bold font-mono text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                {ledger.netCreditBalance ?? 0} credits
              </p>
              <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
                {ledger.hasPrimaryCreditIssued
                  ? `Ref: ${ledger.primaryCreditEntryCode}`
                  : 'No CREDIT_ISSUED entry yet'}
              </p>
            </div>
          </div>

          {Array.isArray(report.riskIndicators) && report.riskIndicators.length > 0 && (
            <div className="p-3.5 rounded-xl bg-red-50/80 dark:bg-red-950/30 border border-red-200 dark:border-red-800/60 space-y-1.5 text-xs">
              <p className="font-semibold text-red-900 dark:text-red-300">
                Compliance Risk Indicators ({report.riskIndicators.length})
              </p>
              <ul className="list-disc list-inside space-y-1 text-red-950 dark:text-red-100">
                {report.riskIndicators.map((r, idx) => (
                  <li key={idx}>
                    <span className="font-mono font-semibold">[{r.severity}]</span> {r.detail}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {Array.isArray(report.missingDocumentation) &&
            report.missingDocumentation.length > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-1.5 text-xs">
                <p className="font-semibold text-amber-900 dark:text-amber-300">
                  Missing Documentation / Prerequisites ({report.missingDocumentation.length})
                </p>
                <ul className="list-disc list-inside space-y-1 text-amber-950 dark:text-amber-100">
                  {report.missingDocumentation.map((m, idx) => (
                    <li key={idx}>{m}</li>
                  ))}
                </ul>
              </div>
            )}

          <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] text-xs space-y-1">
            <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              Audit Summary: {report.auditSummary}
            </p>
            <p className="text-[#25343A]/85 dark:text-[#A9BEC0]">
              Recommended Admin Action: {report.recommendedAdminAction}
            </p>
          </div>
        </>
      ) : (
        <p className="text-xs text-[#25343A]/80 dark:text-[#A9BEC0]">{report.auditSummary}</p>
      )}
    </Card>
  );
}
