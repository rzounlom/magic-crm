DO $$
DECLARE msg text;
BEGIN
  BEGIN
    INSERT INTO resource_reservations (id, "organizationId", "resourceId", status, "slotDate", "startMinute", "endMinute", "sourceType", "updatedAt", "bookingId")
      VALUES ('rh_rr_cross', 'rh_org_a', 'rh_res_a', 'BOOKED', DATE '2027-01-16', 960, 1080, 'BOOKING', now(), 'rh_bk_b');
    RAISE EXCEPTION 'cross-tenant reservation insert unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN
    GET STACKED DIAGNOSTICS msg = CONSTRAINT_NAME;
    RAISE NOTICE 'resource_reservations cross-tenant blocked by %', msg;
    INSERT INTO _rh_results VALUES ('resource_reservations_cross_tenant', msg);
  END;
  BEGIN
    INSERT INTO communication_events (id, "organizationId", channel, kind, status, "inquiryId")
      VALUES ('rh_ce_cross', 'rh_org_b', 'EMAIL', 'BOOKING_CONFIRMATION', 'SENT', 'rh_inq_a');
    RAISE EXCEPTION 'cross-tenant communication insert unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN
    GET STACKED DIAGNOSTICS msg = CONSTRAINT_NAME;
    INSERT INTO _rh_results VALUES ('communication_events_cross_tenant', msg);
  END;
END $$;
