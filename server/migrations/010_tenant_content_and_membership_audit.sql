CREATE TABLE tenant_content_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1,
  status text NOT NULL CHECK (status IN ('draft', 'published', 'archived')),
  client_data jsonb NOT NULL CHECK (jsonb_typeof(client_data) = 'object'),
  allergens jsonb NOT NULL CHECK (jsonb_typeof(allergens) = 'array'),
  menu_index jsonb NOT NULL CHECK (jsonb_typeof(menu_index) = 'object'),
  menu_categories jsonb NOT NULL CHECK (jsonb_typeof(menu_categories) = 'object'),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  UNIQUE (restaurant_id, revision)
);

CREATE TABLE tenant_membership_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  target_user_id uuid NOT NULL,
  actor_user_id uuid,
  action text NOT NULL CHECK (action IN ('provisioned', 'invited', 'role_updated', 'removed')),
  previous_role restaurant_member_role,
  new_role restaurant_member_role,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 300),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX tenant_content_versions_restaurant_revision_idx
  ON tenant_content_versions (restaurant_id, revision DESC);

ALTER TABLE tenant_content_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_membership_audit ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_content_versions_read_member
  ON tenant_content_versions FOR SELECT TO authenticated
  USING (private.has_restaurant_membership(restaurant_id));

CREATE POLICY tenant_content_versions_manage_owner_admin
  ON tenant_content_versions FOR ALL TO authenticated
  USING (private.can_manage_restaurant(restaurant_id))
  WITH CHECK (private.can_manage_restaurant(restaurant_id));

CREATE POLICY tenant_membership_audit_read_owner_admin
  ON tenant_membership_audit FOR SELECT TO authenticated
  USING (private.can_manage_restaurant(restaurant_id));

CREATE POLICY tenant_membership_audit_manage_owner_admin
  ON tenant_membership_audit FOR INSERT TO authenticated
  WITH CHECK (private.can_manage_restaurant(restaurant_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE restaurant_memberships TO authenticated;
GRANT SELECT, INSERT ON TABLE tenant_membership_audit TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE tenant_content_versions TO authenticated;

CREATE POLICY restaurant_memberships_manage_owner_admin
  ON restaurant_memberships FOR ALL TO authenticated
  USING (
    private.can_manage_restaurant(restaurant_id)
  )
  WITH CHECK (
    private.can_manage_restaurant(restaurant_id)
  );
