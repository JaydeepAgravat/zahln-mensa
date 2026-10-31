// A plain, typed data table: <table> with <caption>, <th scope="col"> headers, the first cell
// of each row as <th scope="row">, and an optional totals row in <tfoot>. No library (decided
// 29 Oct): the dashboard shows small, read-only tables; sorting and virtual scrolling would be
// weight nobody uses.
//
// Why real table markup: a screen reader then announces the position and the headers of each
// cell ("Gross, Kasse 1, 44,20 €") as the user moves through it, and the caption names the
// table in the list of tables. Divs styled as a grid say none of that.
import type { ReactNode } from 'react';
import styles from './Table.module.css';

export interface Column<Row> {
  /** Unique within the table; the React key. */
  key: string;
  header: string;
  /** The cell's content for one row. */
  cell: (row: Row) => ReactNode;
  /** `end` for numbers and amounts: right-aligned, with digits of equal width. */
  align?: 'start' | 'end';
}

export interface TableProps<Row> {
  /** Names the table (visible above it and announced by screen readers). */
  caption: ReactNode;
  /** The first column is the row header (<th scope="row">). */
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** A last row set apart in <tfoot>, e.g. the totals of the rows above. */
  footer?: Row;
}

export function Table<Row>({ caption, columns, rows, rowKey, footer }: TableProps<Row>) {
  const renderRow = (row: Row) =>
    columns.map((column, index) => {
      const className = column.align === 'end' ? styles.number : undefined;
      return index === 0 ? (
        <th key={column.key} scope="row" className={className}>
          {column.cell(row)}
        </th>
      ) : (
        <td key={column.key} className={className}>
          {column.cell(row)}
        </td>
      );
    });

  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <caption className={styles.caption}>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={column.align === 'end' ? styles.number : undefined}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>{renderRow(row)}</tr>
          ))}
        </tbody>
        {footer !== undefined && (
          <tfoot>
            <tr>{renderRow(footer)}</tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
