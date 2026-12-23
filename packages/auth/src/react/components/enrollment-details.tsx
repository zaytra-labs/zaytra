import { QRCodeSVG } from "qrcode.react";
import { useAuthUi } from "../provider.js";

interface Enrollment {
  totpURI: string;
  backupCodes: string[];
}

/** Render the one-time material locally and keep it out of navigation and persistence. */
export function EnrollmentDetails({ setup }: { setup: Enrollment }) {
  const { t } = useAuthUi();
  const secret = URL.canParse(setup.totpURI)
    ? new URL(setup.totpURI).searchParams.get("secret")
    : null;
  return (
    <>
      <p className="text-sm">{t.twoFactorScan}</p>
      <div className="self-start rounded-lg border bg-white p-3">
        <QRCodeSVG value={setup.totpURI} size={176} marginSize={0} />
      </div>
      {secret ? (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium">{t.twoFactorKey}</span>
          <code className="rounded-md bg-muted px-2 py-1 font-mono text-sm break-all select-all">
            {secret}
          </code>
        </div>
      ) : null}
      <p className="text-sm">{t.twoFactorBackupCodes}</p>
      <pre className="rounded-md bg-muted p-3 font-mono text-sm select-all">
        {setup.backupCodes.join("\n")}
      </pre>
    </>
  );
}
