import request from './request'

export function getCollectionDocuments() {
  return request.get('/collections')
}

export function getCollectionHistory(docNo) {
  return request.get('/detail/note/history', { params: { bizType: 'billed_unpaid', docNo } })
}

export function saveCollectionFollowup(docNo, payload) {
  return request.put('/detail/note', { ...payload, bizType: 'billed_unpaid', docNo })
}
