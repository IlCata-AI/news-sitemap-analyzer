import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedUrlShape, isPrivateIp, safeLookup } from '../safeUrl';

test('blocks loopback, private, link-local and reserved IPv4', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
});

test('allows public IPv4', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '93.184.216.34']) {
    assert.equal(isPrivateIp(ip), false, ip);
  }
});

test('blocks IPv6 loopback, unique-local, link-local and IPv4-mapped private addresses', () => {
  for (const ip of ['::1', '[::1]', 'fc00::1', 'fd12:3456::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.5']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
});

test('allows public IPv6', () => {
  assert.equal(isPrivateIp('2606:4700:4700::1111'), false);
});

test('URL shape: only http(s), no credentials, no localhost or private literal IPs', () => {
  assert.equal(isAllowedUrlShape('https://news.example.com/sitemap.xml'), true);
  assert.equal(isAllowedUrlShape('http://news.example.com/sitemap.xml'), true);
  assert.equal(isAllowedUrlShape('javascript:alert(1)'), false);
  assert.equal(isAllowedUrlShape('file:///etc/passwd'), false);
  assert.equal(isAllowedUrlShape('https://user:pass@news.example.com/'), false);
  assert.equal(isAllowedUrlShape('http://localhost:3000/api'), false);
  assert.equal(isAllowedUrlShape('http://127.0.0.1/'), false);
  assert.equal(isAllowedUrlShape('http://[::1]/'), false);
  assert.equal(isAllowedUrlShape('http://169.254.169.254/latest/meta-data'), false);
  assert.equal(isAllowedUrlShape('not a url'), false);
});

test('safeLookup refuses hosts that resolve to loopback', async () => {
  await new Promise<void>((resolve, reject) => {
    safeLookup('localhost', {} as any, (err: any) => {
      if (err) return resolve();
      reject(new Error('localhost should be refused'));
    });
  });
});
