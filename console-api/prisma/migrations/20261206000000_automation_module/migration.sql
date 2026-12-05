-- Automation phase 2 (D-AI8): automation opens on every plan; the plan decides how many active
-- rules and runs a month a business gets (the ERP's AUTOMATION_LIMITS by plan key).
UPDATE "plans" SET "modules" = array_append("modules", 'automation') WHERE NOT ('automation' = ANY("modules"));
