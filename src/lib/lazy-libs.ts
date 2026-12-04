// Heavy export/import libraries (xlsx ~430 KB, jspdf + autotable ~350 KB) are
// only needed when someone clicks Download / Upload. Loading them on demand
// keeps them out of every page's first-load JavaScript.

export type XlsxModule = typeof import('xlsx');

let xlsx: Promise<XlsxModule> | null = null;
export function loadXlsx(): Promise<XlsxModule> {
  if (!xlsx) {
    xlsx = import('xlsx');
    xlsx.catch(() => { xlsx = null; });
  }
  return xlsx;
}

export type PdfModules = {
  jsPDF: typeof import('jspdf').default;
  autoTable: typeof import('jspdf-autotable').default;
};

let pdf: Promise<PdfModules> | null = null;
export function loadPdf(): Promise<PdfModules> {
  if (!pdf) {
    pdf = Promise.all([import('jspdf'), import('jspdf-autotable')]).then(([a, b]) => ({
      jsPDF: a.default,
      autoTable: b.default,
    }));
    pdf.catch(() => { pdf = null; });
  }
  return pdf;
}
