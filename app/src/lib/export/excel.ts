import ExcelJS from "exceljs";
import { saveBlob } from "./save";
import type { AppSettings, DocumentSet } from "../../types";
import {
  getForm3Rows,
  getForm4Rows,
  getForm5Rows,
  totalPayment,
} from "../selectors";
import {
  formatDateDocOfficial,
  formatDateShortDoc,
  formatHoursDaysDoc,
  formatMonthYearDoc,
  formatNumberDoc,
  formatTimeDoc,
  thaiBahtText,
  toThaiDigits,
} from "../thai";

const FONT = "TH SarabunIT๙";

function formalName(name: string): string {
  return name.replace(/^น\.ส\./, "นางสาว");
}

type Align = "left" | "center" | "right" | "justify";

function applyCell(
  ws: ExcelJS.Worksheet,
  row: number,
  col: number,
  value: string | number,
  options: {
    bold?: boolean;
    size?: number;
    align?: Align;
    wrap?: boolean;
    fill?: string;
    color?: string;
    rotation?: number;
  } = {},
) {
  const cell = ws.getCell(row, col);
  cell.value = value;
  cell.font = {
    name: FONT,
    size: options.size ?? 12,
    bold: options.bold,
    color: options.color ? { argb: options.color } : undefined,
  };
  cell.alignment = {
    horizontal: options.align ?? "left",
    vertical: "middle",
    wrapText: options.wrap ?? true,
    textRotation: options.rotation,
  };
  if (options.fill) {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: options.fill } };
  }
  return cell;
}

function borderRange(
  ws: ExcelJS.Worksheet,
  top: number,
  left: number,
  bottom: number,
  right: number,
) {
  const border: Partial<ExcelJS.Borders> = {
    top: { style: "thin", color: { argb: "FF000000" } },
    bottom: { style: "thin", color: { argb: "FF000000" } },
    left: { style: "thin", color: { argb: "FF000000" } },
    right: { style: "thin", color: { argb: "FF000000" } },
  };
  for (let row = top; row <= bottom; row += 1) {
    for (let col = left; col <= right; col += 1) {
      ws.getCell(row, col).border = border;
    }
  }
}

function merge(
  ws: ExcelJS.Worksheet,
  top: number,
  left: number,
  bottom: number,
  right: number,
) {
  if (top === bottom && left === right) return;
  ws.mergeCells(top, left, bottom, right);
}

function pageSetup(
  ws: ExcelJS.Worksheet,
  orientation: "portrait" | "landscape",
  options: {
    fitToWidth?: number;
    fitToHeight?: number;
    fitToPage?: boolean;
    scale?: number;
    margins?: Partial<ExcelJS.PageSetup["margins"]>;
  } = {},
) {
  const margins = {
    left: 0.25,
    right: 0.25,
    top: 0.3,
    bottom: 0.3,
    header: 0.2,
    footer: 0.2,
    ...(options.margins ?? {}),
  };
  ws.pageSetup = {
    paperSize: 9,
    orientation,
    fitToPage: options.scale ? true : options.fitToPage ?? true,
    fitToWidth: options.scale ? undefined : options.fitToWidth ?? 1,
    fitToHeight: options.scale
      ? options.fitToHeight
      : options.fitToHeight ?? 0,
    scale: options.scale,
    horizontalCentered: true,
    verticalCentered: false,
    margins,
  };
  ws.views = [{ showGridLines: false }];
}

async function buildWorkbook(workbook: ExcelJS.Workbook, filename: string) {
  const buffer = await workbook.xlsx.writeBuffer();
  return {
    blob: new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    filename,
  };
}

export async function buildScheduleXlsx(set: DocumentSet, settings: AppSettings) {
  const rows = getForm3Rows(set, settings);
  const days = new Date(set.year - 543, set.month, 0).getDate();
  const dayStart = 4;
  const totalCol = dayStart + days;
  const noteCol = totalCol + 1;
  const lastCol = noteCol;
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet("ตารางเวร");
  pageSetup(ws, "landscape", {
    scale: 78,
    margins: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75 },
  });

  ws.getColumn(1).width = 6.140625;
  ws.getColumn(2).width = 25.5703125;
  ws.getColumn(3).width = 9.5703125;
  for (let day = 0; day < days; day += 1) {
    ws.getColumn(dayStart + day).width = 3;
  }
  ws.getColumn(totalCol).width = 16.7109375;
  ws.getColumn(noteCol).width = 16.7109375;

  merge(ws, 1, 1, 1, lastCol);
  applyCell(ws, 1, 1, "ตารางการปฏิบัติงานนอกเวลาราชการ", {
    bold: true,
    size: 16,
    align: "center",
  });
  ws.getRow(1).height = 23.1;
  merge(ws, 2, 1, 2, lastCol);
  applyCell(
    ws,
    2,
    1,
    `ส่วนราชการ ${set.org.hospitalName} จังหวัด ${set.org.province} ประจำเดือน ${formatMonthYearDoc(
      set.month,
      set.year,
    )}`,
    { size: 16, align: "center", bold: true },
  );
  ws.getRow(2).height = 23.1;
  merge(ws, 3, 1, 3, lastCol);
  applyCell(ws, 3, 1, `ลงวันที่ ${formatDateDocOfficial(set.issueDate)}`, {
    size: 16,
    align: "center",
    bold: true,
  });
  ws.getRow(3).height = 23.1;

  merge(ws, 4, 2, 5, 2);
  merge(ws, 4, 3, 5, 3);
  merge(ws, 4, dayStart, 4, dayStart + days - 1);
  merge(ws, 4, totalCol, 5, totalCol);
  merge(ws, 4, noteCol, 5, noteCol);

  applyCell(ws, 4, 1, "ลำดับ", { bold: true, size: 16, align: "center" });
  applyCell(ws, 5, 1, "ที่", { bold: true, size: 16, align: "center" });
  applyCell(ws, 4, 2, "ชื่อ", { bold: true, size: 16, align: "center" });
  applyCell(ws, 4, 3, "ตำแหน่ง", { bold: true, size: 16, align: "center" });
  applyCell(ws, 4, dayStart, "วันที่ปฏิบัติงานนอกเวลาราชการ", {
    bold: true,
    size: 14,
    align: "center",
  });
  applyCell(ws, 4, totalCol, "รวมชม.(วัน)", { bold: true, size: 16, align: "center" });
  applyCell(ws, 4, noteCol, "หมายเหตุ", { bold: true, size: 16, align: "center" });
  for (let day = 1; day <= days; day += 1) {
    applyCell(ws, 5, dayStart + day - 1, toThaiDigits(day), {
      bold: true,
      size: 9,
      align: "center",
    });
  }
  ws.getRow(4).height = 36;
  ws.getRow(5).height = 15.95;

  let rowIndex = 6;
  rows.forEach((row, staffIndex) => {
    const rowSpan = Math.max(1, row.shifts.length);
    merge(ws, rowIndex, 1, rowIndex + rowSpan - 1, 1);
    merge(ws, rowIndex, 2, rowIndex + rowSpan - 1, 2);
    merge(ws, rowIndex, 3, rowIndex + rowSpan - 1, 3);
    merge(ws, rowIndex, totalCol, rowIndex + rowSpan - 1, totalCol);
    merge(ws, rowIndex, noteCol, rowIndex + rowSpan - 1, noteCol);
    applyCell(ws, rowIndex, 1, toThaiDigits(staffIndex + 1), { size: 16, align: "center" });
    applyCell(
      ws,
      rowIndex,
      2,
      `${row.staff.prefix}${row.staff.firstName} ${row.staff.lastName}`,
      { size: 16 },
    );
    applyCell(ws, rowIndex, 3, row.staff.position, { size: 16 });
    applyCell(ws, rowIndex, totalCol, formatHoursDaysDoc(row.totalHours, row.totalDays), {
      size: 16,
      align: "center",
    });
    applyCell(ws, rowIndex, noteCol, "", { size: 16 });
    for (let shiftIndex = 0; shiftIndex < rowSpan; shiftIndex += 1) {
      const shift = row.shifts[shiftIndex];
      for (let day = 1; day <= days; day += 1) {
        const date = `${set.year - 543}-${String(set.month).padStart(2, "0")}-${String(
          day,
        ).padStart(2, "0")}`;
        const value = shift ? row.cells[date]?.[shift.id] ?? "" : "";
        applyCell(ws, rowIndex + shiftIndex, dayStart + day - 1, value, {
          size: 12,
          align: "center",
          wrap: false,
          rotation: 90,
        });
      }
      ws.getRow(rowIndex + shiftIndex).height = 60;
    }
    rowIndex += rowSpan;
  });

  const tableEnd = rowIndex - 1;
  borderRange(ws, 4, 1, Math.max(tableEnd, 5), lastCol);
  ws.pageSetup.printTitlesRow = "4:5";

  return buildWorkbook(
    workbook,
    "3 ตารางการปฏิบัติงานนอกเวลาราชการ.xlsx",
  );
}

export async function buildAttendanceXlsx(
  set: DocumentSet,
  settings: AppSettings,
) {
  const rows = getForm4Rows(set, settings);
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet("บัญชีลงเวลา");
  pageSetup(ws, "portrait", {
    scale: 89,
    fitToHeight: 0,
    margins: {
      left: 0.709,
      right: 0.709,
      top: 0.748,
      bottom: 0.748,
      header: 0.315,
      footer: 0.315,
    },
  });

  const widths = [
    13.42578125,
    9.85546875,
    29.42578125,
    8.85546875,
    10.5703125,
    8.85546875,
    10.5703125,
  ];
  widths.forEach((width, index) => {
    ws.getColumn(index + 1).width = width;
  });

  merge(ws, 1, 1, 1, 7);
  applyCell(ws, 1, 1, "บัญชีลงเวลาปฏิบัติงานนอกเวลาราชการ", {
    bold: false,
    size: 16,
    align: "center",
  });
  ws.getRow(1).height = 24;
  merge(ws, 2, 1, 2, 7);
  applyCell(
    ws,
    2,
    1,
    `${set.org.departmentShort || set.org.department} ${set.org.hospitalName} ประจำเดือน ${formatMonthYearDoc(
      set.month,
      set.year,
    )}`,
    { size: 16, align: "center" },
  );
  ws.getRow(2).height = 24;
  ws.getRow(3).height = 23.25;

  const headers = ["วัน/เดือน/ปี", "เวร", "ชื่อ-สกุล", "เวลามา", "ลายเซ็น", "เวลากลับ", "ลายเซ็น"];
  headers.forEach((header, index) => {
    applyCell(ws, 4, index + 1, header, {
      bold: true,
      size: 16,
      align: "center",
    });
  });
  ws.getRow(4).height = 21;

  const writeRows = (startRow: number, list: typeof rows) => {
    let rowIndex = startRow;
    for (const row of list) {
      if (row.showDate) {
        merge(ws, rowIndex, 1, rowIndex + row.dateSpan - 1, 1);
        applyCell(ws, rowIndex, 1, formatDateShortDoc(row.date), {
          size: 16,
          align: "center",
        });
      }
      if (row.showStaff) {
        merge(ws, rowIndex, 2, rowIndex + row.staffSpan - 1, 2);
        applyCell(ws, rowIndex, 2, "นอกเวลา", { size: 16, align: "center" });
        merge(ws, rowIndex, 3, rowIndex + row.staffSpan - 1, 3);
        applyCell(
          ws,
          rowIndex,
          3,
          `${row.staff.prefix}${row.staff.firstName} ${row.staff.lastName}${
            row.isReplacement ? " (แทน)" : ""
          }`,
          { size: 16 },
        );
      }
      applyCell(ws, rowIndex, 4, !row.timeIn || row.timeIn === "-" ? "" : `${formatTimeDoc(row.timeIn)}น.`, {
        size: 16,
        align: "center",
      });
      applyCell(ws, rowIndex, 5, row.absent ? "-" : "", { size: 16, align: "center" });
      applyCell(ws, rowIndex, 6, !row.timeOut || row.timeOut === "-" ? "" : `${formatTimeDoc(row.timeOut)}น.`, {
        size: 16,
        align: "center",
      });
      applyCell(ws, rowIndex, 7, row.absent ? "-" : "", { size: 16, align: "center" });
      ws.getRow(rowIndex).height = 21;
      rowIndex += 1;
    }
    return rowIndex;
  };

  let rowIndex = writeRows(5, rows);

  if (rows.length === 0) {
    merge(ws, 5, 1, 5, 7);
    applyCell(ws, 5, 1, "ยังไม่ได้กำหนดตารางเวรและรายชื่อผู้ปฏิบัติงาน", {
      align: "center",
      size: 14,
    });
    rowIndex = 6;
  }

  // Break pages only at the end of a date group so the merged date cell and
  // the rows it belongs to always stay on the same printed page.
  const dateGroups: { start: number; end: number; size: number }[] = [];
  rows.forEach((row, index) => {
    if (!row.showDate) return;
    const start = 5 + index;
    const end = start + Math.max(row.dateSpan, 1) - 1;
    dateGroups.push({ start, end, size: end - start + 1 });
  });

  const PAGE_ROWS = 30;
  const breaks: number[] = [];
  let pageRows = 0;
  dateGroups.forEach((group, index) => {
    if (pageRows > 0 && pageRows + group.size > PAGE_ROWS) {
      const remaining = dateGroups
        .slice(index)
        .reduce((sum, item) => sum + item.size, 0);
      // Keep a final page from containing only a stray row or two before the
      // signature block; it should still carry meaningful data.
      if (remaining >= 8) {
        breaks.push(dateGroups[index - 1].end);
        pageRows = 0;
      }
    }
    pageRows += group.size;
  });

  // If the last data page is too full for the signature, start a new page
  // before the final date group. The group is written only once, so the
  // previous page and the signature page do not repeat the same day.
  const lastBreak = breaks.length > 0 ? breaks[breaks.length - 1] : 4;
  const lastPageRows = rowIndex - 1 - lastBreak;
  if (rows.length > 0 && lastPageRows > 18) {
    const lastGroup = dateGroups[dateGroups.length - 1];
    if (lastGroup && lastGroup.start > lastBreak + 1) {
      breaks.push(lastGroup.start - 1);
    }
  }

  if (breaks.length > 0) {
    const breaksApi = ws as unknown as {
      rowBreaks: { id: number; max: number; min: number; man: number }[];
    };
    for (const id of breaks) {
      breaksApi.rowBreaks.push({ id, max: 16383, min: 0, man: 1 });
    }
  }

  borderRange(ws, 4, 1, Math.max(rowIndex - 1, 4), 7);

  const controller = set.signatories.controller;
  const signRow = rowIndex + 1;
  merge(ws, signRow, 4, signRow, 7);
  applyCell(ws, signRow, 4, "ลงชื่อ........................................................", {
    size: 16,
    align: "center",
  });
  merge(ws, signRow + 1, 4, signRow + 1, 7);
  applyCell(ws, signRow + 1, 4, `(${formalName(controller.name)})`, {
    size: 14,
    align: "center",
  });
  merge(ws, signRow + 2, 4, signRow + 2, 7);
  applyCell(ws, signRow + 2, 4, controller.position.split("\n").join(" "), {
    size: 14,
    align: "center",
  });
  ws.getRow(signRow).height = 21;
  ws.getRow(signRow + 1).height = 21;
  ws.getRow(signRow + 2).height = 21;

  ws.pageSetup.printTitlesRow = "4:4";

  return buildWorkbook(
    workbook,
    "4 บัญชีลงเวลาปฏิบัติงานนอกเวลาราชการ.xlsx",
  );
}

export async function buildPaymentXlsx(set: DocumentSet, settings: AppSettings) {
  const rows = getForm5Rows(set, settings);
  const days = new Date(set.year - 543, set.month, 0).getDate();
  const dayStart = 5;
  const totalCol = dayStart + days;
  const amountCol = totalCol + 1;
  const dateCol = amountCol + 1;
  const signCol = dateCol + 1;
  const noteCol = signCol + 1;
  const lastCol = noteCol;
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet("หลักฐานการจ่ายเงิน");
  pageSetup(ws, "landscape", {
    scale: 67,
    margins: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75 },
  });

  ws.getColumn(1).width = 4.42578125;
  ws.getColumn(2).width = 21.28515625;
  ws.getColumn(3).width = 12;
  // ExcelJS omits a column when its width equals its internal default (9),
  // so use a tiny epsilon to keep the explicit 9-character column in the file.
  ws.getColumn(4).width = 9.0001;
  for (let day = 0; day < days; day += 1) {
    ws.getColumn(dayStart + day).width = 3.140625;
  }
  ws.getColumn(totalCol).width = 14.28515625;
  ws.getColumn(amountCol).width = 10.5703125;
  ws.getColumn(dateCol).width = 6.7109375;
  ws.getColumn(signCol).width = 10.42578125;
  ws.getColumn(noteCol).width = 6.42578125;

  merge(ws, 1, 1, 1, lastCol);
  applyCell(ws, 1, 1, "หลักฐานการจ่ายเงินค่าตอบแทนการปฏิบัติงานนอกเวลาราชการ", {
    bold: true,
    size: 16,
    align: "center",
  });
  ws.getRow(1).height = 23.1;
  merge(ws, 2, 1, 2, lastCol);
  applyCell(
    ws,
    2,
    1,
    `ส่วนราชการ ${set.org.hospitalName} จังหวัด ${set.org.province} ประจำเดือน ${formatMonthYearDoc(
      set.month,
      set.year,
    )}`,
    { size: 16, align: "center", bold: true },
  );
  ws.getRow(2).height = 23.1;
  merge(ws, 3, 1, 3, lastCol);
  applyCell(ws, 3, 1, `ลงวันที่ ${formatDateDocOfficial(set.issueDate)}`, {
    size: 16,
    align: "center",
    bold: true,
  });
  ws.getRow(3).height = 23.1;

  merge(ws, 4, 1, 5, 1);
  merge(ws, 4, 2, 5, 2);
  merge(ws, 4, 3, 5, 3);
  merge(ws, 4, 4, 5, 4);
  merge(ws, 4, dayStart, 4, dayStart + days - 1);
  merge(ws, 4, totalCol, 5, totalCol);
  merge(ws, 4, amountCol, 5, amountCol);
  merge(ws, 4, dateCol, 5, dateCol);
  merge(ws, 4, signCol, 5, signCol);
  merge(ws, 4, noteCol, 5, noteCol);

  applyCell(ws, 4, 1, "ลำดับ", { bold: true, size: 11, align: "center" });
  applyCell(ws, 4, 2, "ชื่อ", { bold: true, size: 14, align: "center" });
  applyCell(ws, 4, 3, "ตำแหน่ง", { bold: true, size: 14, align: "center" });
  applyCell(ws, 4, 4, "อัตราเงิน\nตอบแทน", {
    bold: true,
    size: 14,
    align: "center",
  });
  applyCell(ws, 4, dayStart, "วันที่ปฏิบัติงานนอกเวลาราชการ", {
    bold: true,
    size: 16,
    align: "center",
  });
  applyCell(ws, 4, totalCol, "รวมชม.(วัน)", { bold: true, size: 14, align: "center" });
  applyCell(ws, 4, amountCol, "จำนวน\nเงิน (บาท)", {
    bold: true,
    size: 14,
    align: "center",
  });
  applyCell(ws, 4, dateCol, "วัน/เดือน/ปี\nที่รับเงิน", {
    bold: true,
    size: 14,
    align: "center",
  });
  applyCell(ws, 4, signCol, "ลายมือชื่อผู้รับเงิน", {
    bold: true,
    size: 14,
    align: "center",
  });
  applyCell(ws, 4, noteCol, "หมายเหตุ", {
    bold: true,
    size: 14,
    align: "center",
  });
  for (let day = 1; day <= days; day += 1) {
    applyCell(ws, 5, dayStart + day - 1, toThaiDigits(day), {
      bold: true,
      size: 9,
      align: "center",
    });
  }
  ws.getRow(4).height = 36;
  ws.getRow(5).height = 15.95;

  let rowIndex = 6;
  rows.forEach((row, staffIndex) => {
    const rowSpan = Math.max(1, row.shifts.length);
    merge(ws, rowIndex, 1, rowIndex + rowSpan - 1, 1);
    merge(ws, rowIndex, 2, rowIndex + rowSpan - 1, 2);
    merge(ws, rowIndex, 3, rowIndex + rowSpan - 1, 3);
    merge(ws, rowIndex, 4, rowIndex + rowSpan - 1, 4);
    merge(ws, rowIndex, totalCol, rowIndex + rowSpan - 1, totalCol);
    merge(ws, rowIndex, amountCol, rowIndex + rowSpan - 1, amountCol);
    merge(ws, rowIndex, dateCol, rowIndex + rowSpan - 1, dateCol);
    merge(ws, rowIndex, signCol, rowIndex + rowSpan - 1, signCol);
    merge(ws, rowIndex, noteCol, rowIndex + rowSpan - 1, noteCol);
    applyCell(ws, rowIndex, 1, toThaiDigits(staffIndex + 1), { align: "center" });
    applyCell(
      ws,
      rowIndex,
      2,
      `${row.staff.prefix}${row.staff.firstName} ${row.staff.lastName}${
        row.isReplacement ? " (แทน)" : ""
      }`,
      { size: 16 },
    );
    applyCell(ws, rowIndex, 3, row.staff.position, { size: 16 });
    applyCell(ws, rowIndex, 4, formatNumberDoc(row.rate, 2), {
      size: 16,
      align: "center",
    });
    applyCell(ws, rowIndex, totalCol, formatHoursDaysDoc(row.totalHours, row.totalDays), {
      size: 16,
      align: "center",
    });
    applyCell(ws, rowIndex, amountCol, formatNumberDoc(row.amount, 2), {
      size: 16,
      align: "right",
    });
    // The payment date is filled in by the finance officer on paper.
    applyCell(ws, rowIndex, dateCol, "", { size: 16, align: "center" });
    applyCell(ws, rowIndex, signCol, "", { size: 16 });
    applyCell(ws, rowIndex, noteCol, row.note ?? "", { size: 16 });

    for (let shiftIndex = 0; shiftIndex < rowSpan; shiftIndex += 1) {
      const shift = row.shifts[shiftIndex];
      for (let day = 1; day <= days; day += 1) {
        const date = `${set.year - 543}-${String(set.month).padStart(2, "0")}-${String(
          day,
        ).padStart(2, "0")}`;
        const value = shift ? row.cells[date]?.[shift.id] ?? "" : "";
        applyCell(ws, rowIndex + shiftIndex, dayStart + day - 1, value, {
          size: 12,
          align: "center",
          wrap: false,
          rotation: 90,
        });
      }
      ws.getRow(rowIndex + shiftIndex).height = 63;
    }
    rowIndex += rowSpan;
  });

  const tableEnd = rowIndex - 1;
  borderRange(ws, 4, 1, Math.max(tableEnd, 5), lastCol);

  const total = totalPayment(set, settings);
  const totalRow = tableEnd + 2;
  merge(ws, totalRow, 1, totalRow, 3);
  applyCell(ws, totalRow, 1, "รวมจ่ายเงินทั้งสิ้น (ตัวอักษร)", { size: 16 });
  merge(ws, totalRow, 4, totalRow, lastCol);
  applyCell(
    ws,
    totalRow,
    4,
    `.................  ${thaiBahtText(total)}  ................`,
    { size: 16, align: "center", wrap: false },
  );
  ws.getRow(totalRow).height = 24;

  const certifyRow = totalRow + 1;
  merge(ws, certifyRow, 1, certifyRow, lastCol);
  applyCell(
    ws,
    certifyRow,
    1,
    "ขอรับรองว่าผู้ที่รับเงินค่าตอบแทนปฏิบัติงานนอกเวลาดังกล่าว ได้ปฏิบัติงานนอกเวลาจริง",
    { size: 16 },
  );
  ws.getRow(certifyRow + 1).height = 18.75;

  const payer = set.signatories.payer;
  const director = set.signatories.director;

  const third = Math.floor(lastCol / 3);
  const blocks: [number, number][] = [
    [1, third],
    [third + 1, third * 2],
    [third * 2 + 1, lastCol],
  ];
  const sigRows = [
    certifyRow + 2,
    certifyRow + 3,
    certifyRow + 4,
    certifyRow + 5,
  ];
  ws.getRow(certifyRow).height = 21.95;
  for (const row of sigRows) ws.getRow(row).height = 26.1;
  const directorLines = director.position.split("\n").filter(Boolean);
  const signatureBlocks = [
    {
      label: "ลงชื่อ……………………………………  หัวหน้าผู้ควบคุม",
      name: "",
      pos: "",
      bottomLabel: "ลงชื่อ……………………………………  ผู้ตรวจสอบ",
      bottomName: "",
    },
    {
      label: "ลงชื่อ……………………………………  ผู้จ่ายเงิน",
      name: payer.name,
      pos: payer.position,
      bottomLabel: "",
      bottomName: "",
    },
    {
      label: "ลงชื่อ……………………………………  ผู้อนุมัติ",
      name: director.name,
      pos: directorLines[0] ?? "",
      bottomLabel: "",
      bottomName: directorLines[1] ?? "",
    },
  ];
  signatureBlocks.forEach((block, blockIndex) => {
    const [start, end] = blocks[blockIndex];
    const values = [
      block.label,
      block.name ? `(${block.name})` : "",
      blockIndex === 0 ? block.bottomLabel : block.pos,
      blockIndex === 0 ? (block.bottomName ? `(${block.bottomName})` : "") : block.bottomName,
    ];
    values.forEach((value, rowOffset) => {
      merge(ws, sigRows[rowOffset], start, sigRows[rowOffset], end);
      applyCell(ws, sigRows[rowOffset], start, value, {
        size: 16,
        align: "center",
      });
    });
  });

  return buildWorkbook(
    workbook,
    "5 หลักฐานการจ่ายเงินค่าตอบแทน.xlsx",
  );
}


export async function exportScheduleXlsx(set: DocumentSet, settings: AppSettings) {
  const { blob, filename } = await buildScheduleXlsx(set, settings);
  return saveBlob(blob, filename);
}

export async function exportAttendanceXlsx(
  set: DocumentSet,
  settings: AppSettings,
) {
  const { blob, filename } = await buildAttendanceXlsx(set, settings);
  return saveBlob(blob, filename);
}

export async function exportPaymentXlsx(set: DocumentSet, settings: AppSettings) {
  const { blob, filename } = await buildPaymentXlsx(set, settings);
  return saveBlob(blob, filename);
}
