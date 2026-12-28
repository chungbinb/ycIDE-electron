import { COMMUNITY_MODELS, communityModel } from '../../../../shared/communityAccount'
import type { AIModelEntry } from '../../../../shared/plugin/aiContributions'
import type { AICustomModelConfig } from '../../../../shared/ai'

export function modelOptionsFor(plugins: AIModelEntry[], customs: AICustomModelConfig[], allowCommunity: boolean) {
  const direct = plugins.filter(item => !communityModel(item.id)).map(item => ({
    value: item.id,
    label: item.apiKey.kind === 'setting' && item.apiKey.setting === 'aiDeepseekApiKey'
      ? '自带 Key · ' + item.label : item.label,
  }))
  const hosted = allowCommunity ? COMMUNITY_MODELS.map(item => ({ value: item.id, label: item.label })) : []
  const custom = customs.filter(item => !communityModel(item.id)).map(item => ({ value: item.id, label: item.label }))
  return [...direct, ...hosted, ...custom]
}
