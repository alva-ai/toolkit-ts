import { describe, expect, it } from 'vitest';
import {
  countSkillEndpointMetadata,
  getSkillEndpointMetadata,
  listSkillEndpointMetadata,
} from '../../src/resources/skillEndpoints.js';

describe('skill endpoint metadata', () => {
  it('keeps the endpoint registry without subscription-tier fields', () => {
    const endpoints = listSkillEndpointMetadata('arrays-data-api-options');

    expect(endpoints.map((endpoint) => endpoint.file)).toEqual([
      'contracts',
      'kline',
      'greeks',
      'chain',
    ]);
    for (const endpoint of endpoints) {
      expect(endpoint).toEqual({
        skill: 'arrays-data-api-options',
        file: endpoint.file,
        method: 'GET',
        path: endpoint.path,
      });
      expect(endpoint).not.toHaveProperty('tier');
      expect(endpoint).not.toHaveProperty('access');
      expect(endpoint).not.toHaveProperty('required_subscription_tier');
      expect(endpoint).not.toHaveProperty('pro_required');
    }
    expect(countSkillEndpointMetadata()).toBeGreaterThan(0);
  });

  it('matches the Arrays registry of 2026-12-03', () => {
    expect(
      getSkillEndpointMetadata('arrays-data-api-news', 'tv-news')
    ).toMatchObject({ method: 'GET', path: '/api/v1/stocks/tv-news' });
    expect(
      getSkillEndpointMetadata('arrays-data-api-social-feeds', 'x-live-search')
    ).toMatchObject({
      method: 'GET',
      path: '/api/v1/social-feeds/x/live-search',
    });
    expect(
      getSkillEndpointMetadata(
        'arrays-data-api-podcast-transcripts',
        'youtube-video'
      )
    ).toMatchObject({
      method: 'GET',
      path: '/api/v1/other/youtube/videos/{video_id}',
    });
    expect(
      listSkillEndpointMetadata('arrays-data-api-crypto-analytics-passthrough')
    ).toEqual([
      {
        skill: 'arrays-data-api-crypto-analytics-passthrough',
        file: 'passthrough-contract',
        method: 'GET',
        path: '/api/v1/crypto/analytics/query',
      },
    ]);
    expect(
      getSkillEndpointMetadata(
        'arrays-data-api-equity-fundamentals',
        'company-kpi'
      )
    ).toBeUndefined();
  });
});
