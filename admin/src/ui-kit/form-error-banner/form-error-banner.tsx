"use client";

import { Alert, Flex } from "antd";
import type { ReactNode } from "react";
import { FormattedMessage } from "react-intl";
import { LocalizedMessage } from "@/localization";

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
    <Flex vertical gap={8}>
      {transport ? (
        <Alert
          type="error"
          showIcon
          data-testid={`${testId}-transport`}
          title={<FormattedMessage id="admin.core.form.error.transportTitle" />}
          description={<LocalizedMessage value={transport} />}
        />
      ) : null}
      {global.length > 0 ? (
        <Alert
          type="error"
          showIcon
          data-testid={`${testId}-global`}
          title={<FormattedMessage id="admin.core.form.error.rejectedTitle" />}
          description={
            <ul style={{ margin: 0, paddingInlineStart: 16 }}>
              {global.map((message, index) => (
                <li key={`${index}-${message}`}>
                  <LocalizedMessage value={message} />
                </li>
              ))}
            </ul>
          }
        />
      ) : null}
    </Flex>
  );
}
