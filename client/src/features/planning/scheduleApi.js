import { apiRequest, ApiError } from '../../lib/api.js'

const PATH = '/planning/drafts'
const wrongResponse = () => new Error('The SyncAI scheduling API returned an unexpected response. Check that you opened the SyncAI frontend and that it points to the correct API.')

export async function scheduleRequest({ id, assignmentId, ...options }) {
  const result = await apiRequest((id ? PATH + '/' + id : PATH) + (assignmentId ? '/entries/' + assignmentId : ''), options)
  if (id && !assignmentId) {
    if (result?.id !== id || !['accepted', 'discarded'].includes(result?.status)) throw wrongResponse()
  } else if (result?.draft !== null && !(result?.draft?.id && Array.isArray(result.draft.entries) && result.draft.summary)) {
    throw wrongResponse()
  } else if (options.method === 'POST' && result.draft === null) {
    throw wrongResponse()
  }
  return result
}

export function scheduleError(error) {
  if (!(error instanceof ApiError) || error.body?.code) return error.message
  if (error.status === 0) return 'Your browser could not reach the SyncAI API. Check your connection and retry.'
  if ([502, 503, 504].includes(error.status)) {
    return 'The SyncAI API gateway could not complete the request. Retry shortly. If it persists, ask an administrator to check the API health and server logs.'
  }
  if (error.status === 404) return 'The scheduling endpoint is unavailable. Ask an administrator to check that the SyncAI API is running the same release as this page.'
  return error.message
}
