-- A device may be reassigned. Keep each child's historical totals under their own key.
CREATE UNIQUE INDEX "usage_aggregate_device_child_day_kind_subject_source_key"
ON "usage_daily_aggregates" ("deviceId", "childId", "localDate", "kind", "subjectKey", "source");
DROP INDEX "usage_daily_aggregates_deviceId_localDate_kind_subjectKey_source_key";
