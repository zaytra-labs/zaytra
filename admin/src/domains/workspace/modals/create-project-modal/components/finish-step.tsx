"use client";

import { useEffect } from "react";
import { Typography, Progress } from "antd";
import { useStyles } from "../create-project-modal.styles";
import { useProjectProcessing } from "../hooks";
import { BrandLogo } from "@/shared/components/brand-logo";
import { FormattedMessage } from "react-intl";

interface FinishStepProps {
  ready: boolean;
  onComplete: () => void;
}

export function FinishStep({ ready, onComplete }: FinishStepProps) {
  const { styles } = useStyles();
  const progress = useProjectProcessing(ready);

  useEffect(() => {
    if (progress >= 100) {
      const timeout = setTimeout(onComplete, 500);
      return () => clearTimeout(timeout);
    }
  }, [progress, onComplete]);

  return (
    <div className={styles.finishContainer}>
      <Typography.Title level={4} className={styles.finishTitle}>
        <FormattedMessage id="admin.workspace.createProjectModal.finishStep.creatingYourProject" />{" "}
        {Math.round(progress)}%
      </Typography.Title>
      <Typography.Text className={styles.finishSubtitle}>
        <FormattedMessage id="admin.workspace.createProjectModal.finishStep.pleaseWaitWhileWeSetUpYourProject" />
      </Typography.Text>
      <div className={styles.progressContainer}>
        <Progress
          format={() => (
            <div className={styles.progressImageContainer}>
              <div className={styles.progressImage}>
                <BrandLogo noText size={80} />
              </div>
            </div>
          )}
          type="circle"
          percent={progress}
          size={202}
          strokeWidth={5}
          strokeLinecap="butt"
          strokeColor={{
            "0%": "#1890ff",
            "50%": "#722ed1",
            "100%": "#1890ff",
          }}
        />
      </div>
    </div>
  );
}
