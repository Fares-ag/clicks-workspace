import React from "react";
import "./DataTable.css";

const TableContent = ({
  columns = [],
  data = [],
  loading = false,
  onRowClick,
  onEdit,
  onDelete,
  actionIcons = [
    { type: 'edit', icon: '/icons/user.svg', handler: onEdit },
    { type: 'delete', icon: '/icons/admin.svg', handler: onDelete }
  ],
  minWidth
}) => {
  // On a phone each row shows as a card: the first column is its heading and
  // every other cell carries its column name (data-label). From tablet width
  // up the rows keep a minimum width, so the table swipes sideways instead of
  // squeezing its columns (phone audit, 21 Dec 2026).
  const labelOf = (col) =>
    col.mobileLabel ?? (typeof col.title === "string" ? col.title : "");
  const mobileRole = (col, index) => col.mobile || (index === 0 ? "title" : "");
  return (
    <div
      className="table-content"
      style={minWidth ? { "--table-min-width": typeof minWidth === "number" ? `${minWidth}px` : minWidth } : undefined}
    >
      <div className="table-row table-header-row">
        {columns.map((col) => (
          <div
            key={col.key}
            className={`table-cell table-header-cell ${col.align === "center" ? "table-cell-center" : ""}${col.align === "right" ? " table-cell-right" : ""}`}
            style={{
              background: "var(--color-bg-page)",
              color: "var(--color-text-secondary)",
              fontWeight: 500,
              fontSize: 12,
              width: col.width || undefined,
              flex: col.width ? `0 0 ${col.width}` : "1 1 0",
              minWidth: col.width || 0,
            }}
          >
            {col.title}
          </div>
        ))}
      </div>
      {loading ? (
        <div className="table-loading">Loading...</div>
      ) : data.length === 0 ? (
        <div className="table-empty-state">
          <img src="/icons/empty.svg" alt="No data" className="table-empty-icon" />
          <p className="table-empty-text">No records found</p>
        </div>
      ) : (
        data.map((row, idx) => (
          <div
            className={`table-row${onRowClick ? " table-row-clickable" : ""}`}
            key={row._id || idx}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
          >
            {columns.map((col, colIndex) => (
              <div
                data-label={labelOf(col)}
                data-mobile={mobileRole(col, colIndex) || undefined}
                className={`table-cell ${col.align === "center" ? "table-cell-center" : ""}${col.align === "right" ? " table-cell-right" : ""}`}
                key={col.key}
                style={{
                  width: col.width || undefined,
                  flex: col.width ? `0 0 ${col.width}` : "1 1 0",
                  minWidth: col.width || 0,
                }}
              >
                {typeof col.render === "function"
                  ? col.render(row)
                  : row[col.dataIndex]}
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
};

export default TableContent;
