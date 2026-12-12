-- Server-side limits on uploads, so a file that is too big or the wrong type is refused even if someone skips the website.
update storage.buckets set file_size_limit = 10485760,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','image/avif','image/heic','image/heif']
where id in ('product-images','vendor-assets','flyers');
update storage.buckets set file_size_limit = 10485760,
  allowed_mime_types = array['application/pdf','image/jpeg','image/png']
where id = 'vendor-docs';
