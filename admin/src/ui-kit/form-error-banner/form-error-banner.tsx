"use client";

import type { ReactNode } from "react";
import { FormattedMessage } from "react-intl";
import { LocalizedMessage } from "@/localization";
import { LuCircleX } from "react-icons/lu";
import { Alert, AlertTitle, AlertDescription } from "zaytra/admin";

export interface IFormErrorBannerProps {
  /** Transport error: network, 5xx, exception */
  transport?: ReactNode;
  /** Server business errors (`userErrors`) not bound to a field */
  global?: readonly string[];
  /** testid prefix */
  testId?: string;
}

/**
 * Form error banner. Transport errors and `userErrors` are shown separately:
 * the former say the request did not get through, the latter that the server rejected the data.
 */
export function FormErrorBanner({
  transport,
  global = [],
  testId = "form-error",
}: IFormErrorBannerProps) {
  if (!transport && global.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2">
      {transport ? (
        <Alert variant="destructive" data-testid={`${testId}-transport`}>
          <LuCircleX />
          <AlertTitle>
            <FormattedMessage id="admin.core.form.error.transportTitle" />
          </AlertTitle>
          <AlertDescription>
            <LocalizedMessage value={transport} />
          </AlertDescription>
        </Alert>
      ) : null}
      {global.length > 0 ? (
        <Alert variant="destructive" data-testid={`${testId}-global`}>
          <LuCircleX />
          <AlertTitle>
            <FormattedMessage id="admin.core.form.error.rejectedTitle" />
          </AlertTitle>
          <AlertDescription>
            <ul style={{ margin: 0, paddingInlineStart: 16 }}>
              {global.map((message, index) => (
                <li key={`${index}-${message}`}>
                  <LocalizedMessage value={message} />
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
