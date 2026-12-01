import React from 'react';
import { Download, FileSpreadsheet, Printer, X } from 'lucide-react';
import type { Branch, StoreSettings } from '../../../../types/pos';
import {
  fmtReportMoney,
  type GeneratedReport,
  type ReportCellValue,
  type ReportColumn,
} from '../../../../utils/reportsEngine';

interface ReportPrintModalProps {
  report: GeneratedReport;
  branch: Branch;
  settings: StoreSettings;
  onExportExcel: () => void;
  onClose: () => void;
}

function formatCell(col: ReportColumn, val: ReportCellValue | undefined): string {
  if (val === undefined || val === null || val === '') return '—';
  if (typeof val === 'number') {
    if (col.format === 'money') return fmtReportMoney(val);
    if (col.format === 'percent') return `${val.toFixed(1)}%`;
    return val.toLocaleString('en-US');
  }
  return String(val);
}

export const ReportPrintModal: React.FC<ReportPrintModalProps> = ({
  report,
  branch,
  settings,
  onExportExcel,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Report print preview ${report.title}`}
    >
      <div className="w-full max-w-5xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Toolbar */}
        <div className="no-print px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">
              Report Preview — {report.section}: {report.title}
            </h3>
            <p className="text-xs text-slate-500">
              Print directly or choose &ldquo;Save as PDF&rdquo; in the browser print dialog.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportExcel}
              className="h-9 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>Save as PDF</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close report print preview"
              className="w-9 h-9 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet */}
        <div className="p-6 overflow-y-auto bg-slate-100 flex-1">
          <div className="bg-white border border-slate-200 rounded-lg p-7 shadow-sm text-slate-900 max-w-4xl mx-auto space-y-5">
            {/* Store & Report Header */}
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="flex items-start gap-3">
                {settings.showLogoOnReceipt !== false && settings.logoDataUrl && (
                  <img
                    src={settings.logoDataUrl}
                    alt={`${settings.companyName || branch.name} logo`}
                    className="max-h-11 max-w-[120px] object-contain rounded shrink-0"
                  />
                )}
                <div>
                  <div className="font-display text-lg font-extrabold text-slate-900">
                    {settings.companyName || branch.name}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{settings.address || branch.address}</div>
                  <div className="text-xs text-slate-500">
                    Tel: {settings.phone || branch.phone} · Tax ID: {settings.taxNumber || branch.taxNumber}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                  {report.section} Report
                </div>
                <div className="font-display text-xl font-extrabold text-slate-900 mt-0.5">
                  {report.title}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Generated: {new Date(report.generatedAt).toLocaleString()}
                </div>
              </div>
            </div>

            {/* Active Filter Summary */}
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {report.filterSummary.map((chip) => (
                <span
                  key={chip}
                  className="px-2.5 py-1 rounded bg-slate-50 border border-slate-200 text-slate-700 font-medium"
                >
                  {chip}
                </span>
              ))}
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {report.kpis.map((kpi) => (
                <div
                  key={kpi.label}
                  className="p-3 rounded-lg bg-slate-50 border border-slate-200"
                >
                  <div className="text-[11px] text-slate-500 font-medium">{kpi.label}</div>
                  <div className="mt-1 font-mono tabular-nums text-base font-extrabold text-slate-900">
                    {kpi.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Data Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b-2 border-slate-200 text-slate-500 uppercase text-[10px]">
                    {report.columns.map((col) => (
                      <th
                        key={col.key}
                        className={`py-2 px-2 ${
                          col.align === 'right'
                            ? 'text-right'
                            : col.align === 'center'
                              ? 'text-center'
                              : 'text-left'
                        }`}
                      >
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={report.columns.length}
                        className="py-8 text-center text-slate-400"
                      >
                        No data found for the selected filter criteria.
                      </td>
                    </tr>
                  ) : (
                    report.rows.map((row) => (
                      <tr key={row.id}>
                        {report.columns.map((col) => (
                          <td
                            key={col.key}
                            className={`py-2 px-2 ${
                              col.align === 'right'
                                ? 'text-right font-mono tabular-nums'
                                : col.align === 'center'
                                  ? 'text-center'
                                  : 'text-left'
                            } ${col.format === 'money' ? 'font-semibold text-slate-900' : 'text-slate-700'}`}
                          >
                            {formatCell(col, row.cells[col.key])}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
                {report.rows.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold text-slate-900">
                      {report.columns.map((col) => (
                        <td
                          key={col.key}
                          className={`py-2.5 px-2 ${
                            col.align === 'right'
                              ? 'text-right font-mono tabular-nums'
                              : col.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                          }`}
                        >
                          {formatCell(col, report.totals[col.key])}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
