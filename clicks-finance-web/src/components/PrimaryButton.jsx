import React from "react";
import "./PrimaryButton.css";


// Sized by its label unless a width is given, so a short action is not a
// long red bar.
function PrimaryButton({ children, width = "auto", height = "40px", onClick, style = {}, ...props }) {
  return (
    <button
      className="primary-btn"
      style={{
        width,
        height,
        ...style
      }}
      onClick={onClick}
      {...props}
    >
      {children}
    </button>
  );
}

export default PrimaryButton;
