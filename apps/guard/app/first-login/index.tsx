import { useState } from "react";

import { FirstLoginScreen } from "../../src/screens/FirstLoginScreen";
import { useSession } from "../../src/session/SessionContext";

// First-login route (004:T006): layout with a FAKE submit. The real call to
// POST /v1/auth/password and the redirection from the layout come with 004:T007 and T018.
export default function FirstLoginRoute() {
  const { logout } = useSession();
  const [submitting, setSubmitting] = useState(false);
  return (
    <FirstLoginScreen
      submitting={submitting}
      onSubmit={() => {
        setSubmitting(true);
        setTimeout(() => setSubmitting(false), 500); // fake API: nothing is sent
      }}
      onLogout={() => void logout()}
    />
  );
}
