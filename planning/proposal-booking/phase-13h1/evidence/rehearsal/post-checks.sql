SELECT 'applied_migrations' AS check, count(*)::text FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
UNION ALL SELECT 'unfinished_migrations', count(*)::text FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL
UNION ALL SELECT 'phase13_tables', count(*)::text FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN (
  'proposal_sets','proposal_options','proposal_revisions','proposal_line_items','proposal_itinerary_entries',
  'proposal_delivery_manifests','proposal_customer_requests','proposal_inbound_messages',
  'proposal_optional_enhancements','proposal_checkout_attempts','proposal_payment_events','organization_capability_settings')
UNION ALL SELECT 'active_checkout_partial_unique_index', count(*)::text FROM pg_indexes WHERE indexname = 'proposal_checkout_attempts_active_inquiry_unique'
UNION ALL SELECT 'capability_rows_after_migration', count(*)::text FROM organization_capability_settings
UNION ALL SELECT 'capability_column_defaults', string_agg(column_name || '=' || column_default, ',' ORDER BY column_name)
  FROM information_schema.columns WHERE table_name = 'organization_capability_settings' AND data_type = 'boolean'
UNION ALL SELECT 'capability_fk', pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'organization_capability_settings_organizationId_fkey';
