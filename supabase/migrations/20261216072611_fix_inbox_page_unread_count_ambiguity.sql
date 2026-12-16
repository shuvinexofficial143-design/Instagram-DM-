CREATE OR REPLACE FUNCTION public.autoreply_inbox_page(
  p_workspace text,
  p_sender text DEFAULT ''::text,
  p_before_time timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_before_id text DEFAULT NULL::text,
  p_limit integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  aliases text[];
  identity jsonb;
  rows jsonb;
  cursor jsonb;
  unreads jsonb;
  page_limit integer := least(greatest(p_limit, 1), 100);
BEGIN
  IF current_user NOT IN ('service_role', 'postgres')
     AND NOT public.autoreply_memory_can_access(p_workspace) THEN
    RAISE EXCEPTION 'Workspace access required' USING errcode = '42501';
  END IF;

  IF nullif(p_sender, '') IS NOT NULL THEN
    identity := public.autoreply_memory_identity(p_workspace, p_sender);
    SELECT array_agg(value)
      INTO aliases
      FROM jsonb_array_elements_text(identity->'aliases') value;
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object('id', id, 'data', data, 'message_time', message_time)
      ORDER BY message_time DESC, id DESC
    ),
    '[]'
  )
  INTO rows
  FROM (
    SELECT id,
           data || jsonb_build_object('server_updated_at', updated_at) AS data,
           message_time
    FROM public.autoreply_documents
    WHERE user_id = p_workspace
      AND collection = 'inbox_messages'
      AND (aliases IS NULL OR data->>'from_ig_id' = ANY(aliases))
      AND (
        p_before_time IS NULL
        OR (message_time, id) < (p_before_time, coalesce(p_before_id, ''))
      )
    ORDER BY message_time DESC, id DESC
    LIMIT page_limit + 1
  ) AS inbox_page;

  IF jsonb_array_length(rows) > page_limit THEN
    SELECT jsonb_agg(value ORDER BY ordinality)
      INTO rows
      FROM jsonb_array_elements(rows) WITH ORDINALITY
      WHERE ordinality <= page_limit;

    cursor := jsonb_build_object(
      'time', rows->(page_limit - 1)->>'message_time',
      'id', rows->(page_limit - 1)->>'id'
    );
  END IF;

  IF aliases IS NULL THEN
    SELECT coalesce(jsonb_object_agg(sender, unread_count), '{}')
      INTO unreads
      FROM (
        SELECT data->>'from_ig_id' AS sender,
               count(*) AS unread_count
        FROM public.autoreply_documents
        WHERE user_id = p_workspace
          AND collection = 'inbox_messages'
          AND data->>'direction' = 'in'
          AND coalesce(data->>'is_read', 'false') <> 'true'
          AND coalesce(data->>'is_test', 'false') <> 'true'
          AND nullif(data->>'from_ig_id', '') IS NOT NULL
        GROUP BY 1
      ) AS unread_totals;
  END IF;

  RETURN jsonb_build_object(
    'unread_counts', unreads,
    'messages', (
      SELECT coalesce(
        jsonb_agg((value->'data') || jsonb_build_object('id', value->>'id')),
        '[]'
      )
      FROM jsonb_array_elements(rows)
    ),
    'next_cursor', cursor,
    'has_more', cursor IS NOT NULL
  );
END
$function$;
