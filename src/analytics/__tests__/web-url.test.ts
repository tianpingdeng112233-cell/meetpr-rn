import { expect, test } from '@jest/globals';
import { isAllowedWebUrl } from '../web-url';

test.each([
  'https://meetpr.cn', 'https://meetpr.cn/privacy/#injury-consent',
  'https://a.b.meetpr.cn/support/?q=test', 'https://beian.miit.gov.cn/',
])('allows %s', url => expect(isAllowedWebUrl(url)).toBe(true));

test.each([
  undefined, '', 'https://-bad.meetpr.cn/', 'http://meetpr.cn/', 'https://meetpr.app/', 'https://evilmeetpr.cn/',
  'https://meetpr.cn.example.org', 'https://other.beian.miit.gov.cn/',
  'https://meetpr.cn@evil.org/', 'https://evil.org\\@meetpr.cn/',
  'javascript:alert(1)', 'intent://meetpr.cn/', 'file:///meetpr.cn',
])('blocks %s', url => expect(isAllowedWebUrl(url)).toBe(false));
