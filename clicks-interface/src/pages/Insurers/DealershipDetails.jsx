import React from "react";
import { useParams } from "react-router-dom";
import InsurerDetails from "./InsurerDetails.jsx";
import DealerSetup from "./DealerSetup.jsx";

/**
 * A dealership's screen: the same terms, logins and cars as an insurer's
 * (InsurerDetails), then its cover plans and branches.
 */
function DealershipDetails() {
  const { id } = useParams();
  return (
    <>
      <InsurerDetails />
      <DealerSetup insurerId={id} />
    </>
  );
}

export default DealershipDetails;
