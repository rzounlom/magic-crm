-- Synthetic pre-Phase-13 legacy data for the 13H.1 migration rehearsal. Two fake tenants.
BEGIN;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['a','b'] LOOP
    INSERT INTO organizations (id, name, slug, timezone, currency, "updatedAt")
      VALUES ('rh_org_'||t, 'Rehearsal Tenant '||upper(t), 'rehearsal-tenant-'||t, 'America/Chicago', 'USD', now());
    INSERT INTO locations (id, "organizationId", name, slug, timezone, "updatedAt")
      VALUES ('rh_loc_'||t, 'rh_org_'||t, 'Main', 'main', 'America/Chicago', now());
    INSERT INTO user_profiles (id, "clerkUserId", "organizationId", "updatedAt")
      VALUES ('rh_user_'||t, 'clerk_rh_user_'||t, 'rh_org_'||t, now());
    INSERT INTO inquiries (id, "organizationId", status, source, "customerEmail", "customerEmailNormalized", "updatedAt", "locationId")
      VALUES ('rh_inq_'||t, 'rh_org_'||t, 'NEW', 'PUBLIC_FORM', 'pat.'||t||'@example.com', 'pat.'||t||'@example.com', now(), 'rh_loc_'||t);
    INSERT INTO bookings (id, "organizationId", "inquiryId", "bookingNumber", status, "eventDate", "startTime", "endTime",
                          "startMinute", "endMinute", "guestCount", "subtotalCents", "totalCents", currency, "customerEmail", payload, "updatedAt")
      VALUES ('rh_bk_'||t, 'rh_org_'||t, 'rh_inq_'||t, 'RH-'||upper(t)||'-0001', 'CONFIRMED', DATE '2027-01-15', '16:00', '18:00',
              960, 1080, 20, 50000, 50000, 'USD', 'pat.'||t||'@example.com', '{"synthetic":true}'::jsonb, now());
    INSERT INTO resource_types (id, "organizationId", name, slug, "updatedAt")
      VALUES ('rh_rt_'||t, 'rh_org_'||t, 'Lane', 'lane', now());
    INSERT INTO resources (id, "organizationId", "resourceTypeId", name, "displayOrder", "updatedAt", "locationId")
      VALUES ('rh_res_'||t, 'rh_org_'||t, 'rh_rt_'||t, 'Lane 1', 1, now(), 'rh_loc_'||t);
    INSERT INTO resource_reservations (id, "organizationId", "resourceId", status, "slotDate", "startMinute", "endMinute",
                                       "sourceType", "updatedAt", "bookingId", "inquiryId", "locationId", "createdByUserProfileId")
      VALUES ('rh_rr_'||t, 'rh_org_'||t, 'rh_res_'||t, 'BOOKED', DATE '2027-01-15', 960, 1080,
              'BOOKING', now(), 'rh_bk_'||t, 'rh_inq_'||t, 'rh_loc_'||t, 'rh_user_'||t);
    INSERT INTO communication_events (id, "organizationId", channel, kind, status, "inquiryId", "bookingId")
      VALUES ('rh_ce_'||t, 'rh_org_'||t, 'EMAIL', 'BOOKING_CONFIRMATION', 'SENT', 'rh_inq_'||t, 'rh_bk_'||t);
    INSERT INTO sales_knowledge_items (id, "organizationId", type, name, "shortDescription", details, "updatedAt")
      VALUES ('rh_ski_'||t, 'rh_org_'||t, 'ACTIVITY', 'Bowling', 'Lanes', 'Two hours of bowling', now());
    INSERT INTO knowledge_resource_requirements (id, "organizationId", "salesKnowledgeItemId", "resourceTypeId", "quantityRule", "updatedAt")
      VALUES ('rh_krr_'||t, 'rh_org_'||t, 'rh_ski_'||t, 'rh_rt_'||t, 'FIXED', now());
    INSERT INTO product_categories (id, "organizationId", slug, name, "updatedAt")
      VALUES ('rh_pc_'||t, 'rh_org_'||t, 'general', 'General', now());
    INSERT INTO products (id, "organizationId", "categoryId", slug, name, kind, audience, "updatedAt", "locationId")
      VALUES ('rh_prod_'||t, 'rh_org_'||t, 'rh_pc_'||t, 'lane', 'Bowling lane', 'ADD_ON', 'ALL', now(), 'rh_loc_'||t);
    INSERT INTO product_resource_requirements (id, "organizationId", "productId", "resourceTypeId", "quantityRule", "updatedAt")
      VALUES ('rh_prr_'||t, 'rh_org_'||t, 'rh_prod_'||t, 'rh_rt_'||t, 'FIXED', now());
    INSERT INTO attraction_interests (id, "organizationId", slug, label, "updatedAt")
      VALUES ('rh_ai_'||t, 'rh_org_'||t, 'bowling', 'Bowling', now());
    INSERT INTO attraction_interest_products (id, "organizationId", "attractionInterestId", "productId")
      VALUES ('rh_aip_'||t, 'rh_org_'||t, 'rh_ai_'||t, 'rh_prod_'||t);
    INSERT INTO location_operating_hours_policies (id, "organizationId", "locationId", "updatedAt")
      VALUES ('rh_ohp_'||t, 'rh_org_'||t, 'rh_loc_'||t, now());
    INSERT INTO location_operating_hours_exceptions (id, "organizationId", "locationId", "policyId", "localDate", kind, "updatedAt")
      VALUES ('rh_ohe_'||t, 'rh_org_'||t, 'rh_loc_'||t, 'rh_ohp_'||t, DATE '2027-01-01', 'CLOSED', now());
    INSERT INTO operating_hours_staff_exceptions (id, "organizationId", "locationId", purpose, "slotDate", "startMinute", "endMinute",
                                                  "overriddenStatus", reason, "authorizedByUserProfileId", "expiresAt", "updatedAt",
                                                  "inquiryId", "bookingId", "revokedByUserProfileId")
      VALUES ('rh_ose_'||t, 'rh_org_'||t, 'rh_loc_'||t, 'HOLD', DATE '2027-01-15', 960, 1080,
              'CLOSED', 'Synthetic rehearsal exception', 'rh_user_'||t, now() + interval '1 day', now(),
              'rh_inq_'||t, 'rh_bk_'||t, 'rh_user_'||t);
  END LOOP;
END $$;
COMMIT;
