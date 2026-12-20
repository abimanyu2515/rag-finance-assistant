/**
 * Reads a `data: {json}` server sent event stream (POST /api/chat and
 * POST /api/actions/:id/approve) and calls onEvent once per event, in order.
 * A network chunk can end in the middle of an event, so lines are buffered.
 */
export const readSSE = async (response: Response, onEvent: (event: Record<string, unknown>) => void) => {
  if (!response.body) throw new Error('No response body')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      let event: Record<string, unknown>
      try {
        event = JSON.parse(line.slice('data: '.length))
      } catch (e) {
        console.error('Error parsing message chunk:', e)
        continue
      }
      onEvent(event)
    }
  }
}
