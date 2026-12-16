-- Remove only the obsolete nested product-variant representation.
-- Keep each standalone product, its images, style identifiers, Instagram ad/reel/post
-- references, and customer instructions intact; those fields are still used by
-- catalog recognition and source attribution. The editor/runtime now use one row
-- per product and will not recreate nested variants.
UPDATE public.autoreply_documents
   SET data = data - 'variants' - 'parent_product_id' - 'variant_id',
       updated_at = now()
 WHERE collection = 'catalog_products'
   AND (data ? 'variants' OR data ? 'parent_product_id' OR data ? 'variant_id');

NOTIFY pgrst, 'reload schema';
