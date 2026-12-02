-- ============================================================================
-- BLUETORN CRM — MIGRATION 008: COMPOSITE PERFORMANCE INDEXES
-- Target: MySQL 8.0+ / MariaDB 10.3+ (Hostinger phpMyAdmin / MySQL CLI)
-- Engine: InnoDB, Charset: utf8mb4 / utf8mb4_unicode_ci
-- Safe & Non-destructive: Additive indexes only; preserves all existing data.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. LEADS: WORKSPACE + SORT / ASSIGNEE INDEXES
-- ----------------------------------------------------------------------------
ALTER TABLE `leads`
  ADD KEY IF NOT EXISTS `idx_leads_ws_received` (`workspace_id`, `received_at`),
  ADD KEY IF NOT EXISTS `idx_leads_ws_assigned` (`workspace_id`, `assigned_to`);

-- ----------------------------------------------------------------------------
-- 2. CUSTOMERS: WORKSPACE + SORT / ASSIGNEE INDEXES
-- ----------------------------------------------------------------------------
ALTER TABLE `customers`
  ADD KEY IF NOT EXISTS `idx_customers_ws_created` (`workspace_id`, `created_at`),
  ADD KEY IF NOT EXISTS `idx_customers_ws_assigned` (`workspace_id`, `assigned_to`);

-- ----------------------------------------------------------------------------
-- 3. PROPERTIES: WORKSPACE + SORT / ASSIGNEE INDEXES
-- ----------------------------------------------------------------------------
ALTER TABLE `properties`
  ADD KEY IF NOT EXISTS `idx_properties_ws_created` (`workspace_id`, `created_at`),
  ADD KEY IF NOT EXISTS `idx_properties_ws_assigned` (`workspace_id`, `assigned_to`);

-- ----------------------------------------------------------------------------
-- 4. TASKS: WORKSPACE + DUE / ASSIGNEE INDEXES
-- ----------------------------------------------------------------------------
ALTER TABLE `tasks`
  ADD KEY IF NOT EXISTS `idx_tasks_ws_due` (`workspace_id`, `due_at`),
  ADD KEY IF NOT EXISTS `idx_tasks_ws_assigned` (`workspace_id`, `assigned_to`);

-- ----------------------------------------------------------------------------
-- 5. INVOICES & PAYMENTS: WORKSPACE + DATE INDEXES
-- ----------------------------------------------------------------------------
ALTER TABLE `invoices`
  ADD KEY IF NOT EXISTS `idx_invoices_ws_issue` (`workspace_id`, `issue_date`, `created_at`);

ALTER TABLE `payments`
  ADD KEY IF NOT EXISTS `idx_payments_ws_paid` (`workspace_id`, `paid_at`);

-- ----------------------------------------------------------------------------
-- 6. LEAD ACTIVITIES & CALENDAR EVENTS: WORKSPACE + TIME INDEXES
-- ----------------------------------------------------------------------------
ALTER TABLE `lead_activities`
  ADD KEY IF NOT EXISTS `idx_lead_act_ws_created` (`workspace_id`, `created_at`);

ALTER TABLE `calendar_events`
  ADD KEY IF NOT EXISTS `idx_events_ws_start` (`workspace_id`, `start_at`);
