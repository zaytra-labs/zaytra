-- Up Migration
-- AppWorkflowActivation releases its schedule by launch ID when the launch ends.
CREATE UNIQUE INDEX app_schedule_in_flight
  ON apps.app_installation_schedules(in_flight_workflow_id)
  WHERE in_flight_workflow_id IS NOT NULL;
