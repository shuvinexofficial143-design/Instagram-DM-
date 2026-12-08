-- Flatten nested catalog variants into independent product records before
-- removing the legacy parent/variant model. The original parent row is deleted
-- only after every valid child product has been inserted.
do $$
begin
  if exists (
    select 1
      from public.autoreply_documents parent
      cross join lateral jsonb_array_elements(parent.data->'variants') as child(value)
      join public.autoreply_documents existing
        on existing.user_id = parent.user_id
       and existing.collection = 'catalog_products'
       and existing.id = child.value->>'id'
     where parent.collection = 'catalog_products'
       and jsonb_typeof(parent.data->'variants') = 'array'
       and jsonb_array_length(parent.data->'variants') > 0
  ) then
    raise exception 'Catalog variant migration stopped: a variant ID already exists as a product';
  end if;
end;
$$;

insert into public.autoreply_documents(user_id, collection, id, data)
select
  parent.user_id,
  'catalog_products',
  child.value->>'id',
  jsonb_strip_nulls(jsonb_build_object(
    'id', child.value->>'id',
    'catalog_id', coalesce(parent.data->>'catalog_id', 'default'),
    'name', left(trim(child.value->>'name'), 150),
    'price', coalesce(nullif(trim(child.value->>'price'), ''), parent.data->>'price', ''),
    'description', left(
      concat_ws(' · ',
        nullif(trim(child.value->>'description'), ''),
        case when nullif(trim(child.value->>'color'), '') is not null then 'Color: ' || trim(child.value->>'color') end,
        case when nullif(trim(child.value->>'size'), '') is not null then 'Size: ' || trim(child.value->>'size') end
      ),
      4000
    ),
    'url', coalesce(parent.data->>'url', ''),
    'images', case
      when jsonb_typeof(child.value->'images') = 'array'
       and jsonb_array_length(child.value->'images') > 0 then child.value->'images'
      else coalesce(parent.data->'images', '[]'::jsonb)
    end,
    'active', coalesce(parent.data->'active', 'true'::jsonb),
    'style_number', nullif(trim(child.value->>'style_number'), ''),
    'cod', parent.data->'cod',
    'delivery_time', parent.data->'delivery_time',
    'availability', coalesce(child.value->'availability', parent.data->'availability'),
    'customization', parent.data->'customization',
    'customer_photo_min', coalesce(child.value->'customer_photo_min', parent.data->'customer_photo_min'),
    'customer_photo_max', coalesce(child.value->'customer_photo_max', parent.data->'customer_photo_max'),
    'customer_photo_instructions', coalesce(child.value->'customer_instructions', parent.data->'customer_photo_instructions'),
    'customer_instructions', nullif(concat_ws(E'\n',
      nullif(parent.data->>'customer_instructions', ''),
      nullif(child.value->>'customer_instructions', '')
    ), ''),
    'required_customer_fields', (
      select coalesce(jsonb_agg(to_jsonb(fields.field)), '[]'::jsonb)
        from (
          select distinct field
            from (
              select jsonb_array_elements_text(coalesce(parent.data->'required_customer_fields', '[]'::jsonb)) as field
              union all
              select jsonb_array_elements_text(coalesce(child.value->'required_customer_fields', '[]'::jsonb)) as field
            ) combined
           where field <> ''
        ) fields
    ),
    'sales_notes', nullif(concat_ws(E'\n',
      nullif(parent.data->>'sales_notes', ''),
      nullif(child.value->>'sales_notes', '')
    ), ''),
    'ad_refs', coalesce(child.value->'ad_refs', parent.data->'ad_refs', '[]'::jsonb),
    'reel_refs', coalesce(child.value->'reel_refs', parent.data->'reel_refs', '[]'::jsonb),
    'post_refs', coalesce(parent.data->'post_refs', '[]'::jsonb),
    'updated_at', now()
  ))
from public.autoreply_documents parent
cross join lateral jsonb_array_elements(parent.data->'variants') as child(value)
where parent.collection = 'catalog_products'
  and jsonb_typeof(parent.data->'variants') = 'array'
  and jsonb_array_length(parent.data->'variants') > 0
  and nullif(trim(child.value->>'id'), '') is not null
  and nullif(trim(child.value->>'name'), '') is not null;

delete from public.autoreply_documents parent
where parent.collection = 'catalog_products'
  and jsonb_typeof(parent.data->'variants') = 'array'
  and jsonb_array_length(parent.data->'variants') > 0;

-- Remove obsolete nested/parent fields from all remaining product documents.
update public.autoreply_documents
   set data = data - 'variants' - 'parent_product_id' - 'variant_id' - 'collection_name',
       updated_at = now()
 where collection = 'catalog_products'
   and (data ? 'variants' or data ? 'parent_product_id' or data ? 'variant_id' or data ? 'collection_name');

notify pgrst, 'reload schema';
