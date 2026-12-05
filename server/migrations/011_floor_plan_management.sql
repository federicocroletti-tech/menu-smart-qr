GRANT INSERT ON TABLE dining_areas, restaurant_tables TO authenticated;
GRANT UPDATE (name, online_bookable) ON dining_areas TO authenticated;
GRANT UPDATE (name, shape, x, y, width, height, rotation, min_capacity,
  standard_capacity, max_capacity, combinable, online_bookable, active)
  ON restaurant_tables TO authenticated;

CREATE POLICY dining_areas_manage_tenant ON dining_areas
  FOR ALL TO authenticated
  USING (private.can_manage_restaurant(restaurant_id))
  WITH CHECK (private.can_manage_restaurant(restaurant_id));

CREATE POLICY restaurant_tables_manage_tenant ON restaurant_tables
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM dining_areas area
    WHERE area.id = dining_area_id
      AND private.can_manage_restaurant(area.restaurant_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM dining_areas area
    WHERE area.id = dining_area_id
      AND private.can_manage_restaurant(area.restaurant_id)
  ));
