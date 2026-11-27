/**
 * The dev server's stream-trace endpoint (rspack.config.ts). It writes to the developer's disk,
 * and the dev server listens on every interface, so only this machine may write, by POST, a
 * bounded JSON line.
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { describe, it } from 'node:test'
import {
  createStreamTraceHandler,
  type StreamTraceRequest,
  type StreamTraceResponse,
} from '../../rspack.config.js'

const MAX_BYTES = 64 * 1024

/** Sends one request through the handler; resolves with status, headers, destroy flag, and lines written. */
const send = (request: { method: string; from: string; body: string }) =>
  new Promise<{
    status: number
    headers: Map<string, string>
    destroyed: boolean
    lines: string[]
  }>((resolve) => {
    const lines: string[] = []
    const headers = new Map<string, string>()
    let destroyed = false
    const emitter = new EventEmitter()
    const req: StreamTraceRequest = {
      method: request.method,
      socket: { remoteAddress: request.from },
      on: emitter.on.bind(emitter) as StreamTraceRequest['on'],
      destroy: (() => {
        destroyed = true
        return req
      }) as StreamTraceRequest['destroy'],
    }
    const res: StreamTraceResponse = {
      statusCode: 200,
      setHeader: ((name: string, value: string | number | readonly string[]) => {
        headers.set(name.toLowerCase(), String(value))
        return res
      }) as StreamTraceResponse['setHeader'],
      end: (() => {
        queueMicrotask(() => resolve({ status: res.statusCode, headers, destroyed, lines }))
        return res
      }) as StreamTraceResponse['end'],
    }
    createStreamTraceHandler((line) => lines.push(line))(req, res)
    for (let at = 0; at < request.body.length; at += 16_384) {
      emitter.emit('data', Buffer.from(request.body.slice(at, at + 16_384)))
    }
    emitter.emit('end')
  })

const trace = JSON.stringify({ round: 0, firstEventMs: 12, blocks: [] })

describe('dev stream-trace endpoint', () => {
  it('appends one line for a JSON POST from loopback addresses and accepts exact 64 KB limit', async () => {
    for (const from of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
      const { status, lines, destroyed } = await send({ method: 'POST', from, body: trace })
      assert.equal(status, 204, from)
      assert.equal(destroyed, false, from)
      assert.deepEqual(lines, [`${trace}\n`], from)
    }

    const prefix = '{"p":"'
    const suffix = '"}'
    const exactMax = `${prefix}${'a'.repeat(MAX_BYTES - prefix.length - suffix.length)}${suffix}`
    assert.equal(exactMax.length, MAX_BYTES)
    const atLimit = await send({ method: 'POST', from: '127.0.0.1', body: exactMax })
    assert.equal(atLimit.status, 204)
    assert.equal(atLimit.destroyed, false)
    assert.equal(atLimit.lines.length, 1)
  })

  it('refuses remote hosts (403), non-POST methods (405 + Allow), invalid JSON (400), and >64 KB bodies (413 + destroy)', async () => {
    for (const from of ['192.168.1.20', '100.114.208.4']) {
      const res = await send({ method: 'POST', from, body: trace })
      assert.equal(res.status, 403, from)
      assert.deepEqual(res.lines, [])
    }

    const badMethod = await send({ method: 'GET', from: '127.0.0.1', body: '' })
    assert.equal(badMethod.status, 405)
    assert.equal(badMethod.headers.get('allow'), 'POST')
    assert.deepEqual(badMethod.lines, [])

    const badJson = await send({ method: 'POST', from: '127.0.0.1', body: 'not json' })
    assert.equal(badJson.status, 400)
    assert.deepEqual(badJson.lines, [])

    const prefix = '{"p":"'
    const suffix = '"}'
    const overByOne = `${prefix}${'a'.repeat(MAX_BYTES - prefix.length - suffix.length + 1)}${suffix}`
    assert.equal(overByOne.length, MAX_BYTES + 1)
    const tooLarge = await send({ method: 'POST', from: '127.0.0.1', body: overByOne })
    assert.equal(tooLarge.status, 413)
    assert.equal(tooLarge.destroyed, true, 'oversized request must destroy socket')
    assert.deepEqual(tooLarge.lines, [])
  })
})
