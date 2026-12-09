"use client";

import { useState, useCallback } from "react";
import { useForm, FormProvider } from "react-hook-form";
import { Button, Steps } from "antd";
import {
  LuFolderKanban as ProjectOutlined,
  LuGlobe as GlobalOutlined,
  LuRocket as RocketOutlined,
  LuArrowLeft as ArrowLeftOutlined,
} from "react-icons/lu";
import { useModalStackContext, ModalFrame } from "@/layouts/modals";
import { Paper } from "@/ui-kit/paper";
import type { ICreateProjectModalPayload } from "../../modals";
import { useStyles } from "./create-project-modal.styles";
import { CreateProjectSteps, type ICreateProjectFormValues } from "./types";
import { InformationStep, LocalizationStep, FinishStep } from "./components";
import { useIntl, FormattedMessage } from "react-intl";

const STEP_ITEMS = [
  {
    title: <FormattedMessage id="admin.workspace.createProjectModal.information" />,
    icon: <ProjectOutlined />,
  },
  {
    title: <FormattedMessage id="admin.workspace.createProjectModal.localization" />,
    icon: <GlobalOutlined />,
  },
  {
    title: <FormattedMessage id="admin.workspace.createProjectModal.finish" />,
    icon: <RocketOutlined />,
  },
];

const DEFAULT_VALUES: ICreateProjectFormValues = {
  name: "",
  country: null,
  locales: [],
};

export const CreateProjectModal = () => {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const { payload, forcePop } = useModalStackContext();
  const typedPayload = payload as ICreateProjectModalPayload;

  const [currentStep, setCurrentStep] = useState(CreateProjectSteps.Information);
  const [projectReady, setProjectReady] = useState(false);

  const methods = useForm<ICreateProjectFormValues>({
    defaultValues: DEFAULT_VALUES,
  });

  const handleSubmit = methods.handleSubmit(async () => {
    setCurrentStep(CreateProjectSteps.Finish);
    setTimeout(() => setProjectReady(true), 500);
  });

  const handleComplete = useCallback(() => {
    const values = methods.getValues();
    typedPayload.onCreate?.({
      name: values.name,
      country: values.country!,
      locales: values.locales,
    });
    forcePop();
  }, [methods, typedPayload, forcePop]);

  const handleNext = useCallback(async () => {
    if (currentStep === CreateProjectSteps.Information) {
      const isValid = await methods.trigger("name");
      if (isValid) {
        setCurrentStep(CreateProjectSteps.Localization);
      }
    } else if (currentStep === CreateProjectSteps.Localization) {
      const isValid = await methods.trigger(["country", "locales"]);
      if (isValid) {
        handleSubmit();
      }
    }
  }, [currentStep, methods, handleSubmit]);

  const handlePrev = useCallback(() => {
    setCurrentStep((prev) => prev - 1);
  }, []);

  const canProceed = currentStep !== CreateProjectSteps.Finish;
  const canGoBack = currentStep > CreateProjectSteps.Information;

  return (
    <ModalFrame
      name="create-project"
      title={adminIntl.formatMessage({
        id: "admin.workspace.createProjectModal.createNewProject",
      })}
      dirty={methods.formState.isDirty}
      bodyClassName={styles.container}
    >
      <Paper className={styles.card}>
        <div className={styles.stepsContainer}>
          <Steps current={currentStep} items={STEP_ITEMS} size="small" />
        </div>

        <FormProvider {...methods}>
          <div className={styles.content}>
            {currentStep === CreateProjectSteps.Information && <InformationStep />}
            {currentStep === CreateProjectSteps.Localization && <LocalizationStep />}
            {currentStep === CreateProjectSteps.Finish && (
              <FinishStep ready={projectReady} onComplete={handleComplete} />
            )}
          </div>

          {canProceed && (
            <div className={styles.navigation}>
              <div>
                {canGoBack && (
                  <Button icon={<ArrowLeftOutlined />} onClick={handlePrev}>
                    <FormattedMessage id="admin.workspace.createProjectModal.back" />
                  </Button>
                )}
              </div>
              <Button type="primary" onClick={handleNext}>
                {currentStep === CreateProjectSteps.Localization ? (
                  <FormattedMessage id="admin.workspace.createProjectModal.createProject" />
                ) : (
                  <FormattedMessage id="admin.workspace.createProjectModal.next" />
                )}
              </Button>
            </div>
          )}
        </FormProvider>
      </Paper>
    </ModalFrame>
  );
};
