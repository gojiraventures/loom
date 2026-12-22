export async function receipt(id: string) {
  const token = process.env.BUFFER_ACCESS_TOKEN;
  if (!token) return { status: 'credentials' } as const;
  try {
    const response = await fetch('https://api.buffer.com/graphql', {
      method: 'POST',
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'query Receipt($input: PostInput!) { post(input: $input) { id status sentAt } }',
        variables: { input: { id } },
      }),
    });
    if ([401, 403].includes(response.status)) return { status: 'credentials' } as const;
    if (!response.ok) return { status: 'unavailable' } as const;
    const { data, errors } = await response.json();
    if (Array.isArray(errors) && errors.some(e => ['FORBIDDEN', 'UNAUTHENTICATED'].includes(e?.extensions?.code)))
      return { status: 'credentials' } as const;
    const post = data?.post;
    if (errors?.length || post?.id !== id) return { status: 'unknown' } as const;
    const status = String(post.status).toLowerCase();
    if (
      status === 'sent' &&
      typeof post.sentAt === 'string' &&
      Number.isFinite(Date.parse(post.sentAt)) &&
      Date.parse(post.sentAt) <= Date.now()
    )
      return { status: 'sent', sentAt: new Date(post.sentAt).toISOString() } as const;
    if (status === 'scheduled' || status === 'sending' || status === 'draft' || status === 'error')
      return { status } as const;
    return { status: 'unknown' } as const;
  } catch {
    return { status: 'unavailable' } as const;
  }
}
