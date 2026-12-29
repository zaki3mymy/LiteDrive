const REGION = 'ap-northeast-1'
const S3_HOST = `litedrive-e2e.s3.${REGION}.amazonaws.com`
const COGNITO_IDP_HOST = `cognito-idp.${REGION}.amazonaws.com`
const COGNITO_IDENTITY_HOST = `cognito-identity.${REGION}.amazonaws.com`

// Amplifyは既定のアクセスレベル（guest / public）のオブジェクトをこの接頭辞の下に置く
const PUBLIC_PREFIX = 'public/'

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': '*',
  'access-control-allow-headers': '*',
  'access-control-expose-headers': '*'
}

export const TEST_USER = { username: 'e2e-user', password: 'dummy-password' }

/**
 * ブラウザからAWSへの通信に、メモリ上のCognitoとS3として応答する。
 *
 * aws-amplifyをモジュールごと差し替えないのは、aws-amplifyの更新による不具合を検出するため。
 */
export class FakeAws {
  #objects = new Map()
  unexpectedRequests = []

  async install(page) {
    await page.route(
      (url) => url.hostname !== 'localhost',
      (route) => this.#handle(route)
    )
  }

  putObject(key, content = '') {
    this.#objects.set(PUBLIC_PREFIX + key, {
      body: Buffer.from(content),
      lastModified: new Date('2026-01-02T03:04:05Z')
    })
  }

  getObject(key) {
    return this.#objects.get(PUBLIC_PREFIX + key)?.body
  }

  keys() {
    return [...this.#objects.keys()].map((key) => key.slice(PUBLIC_PREFIX.length)).sort()
  }

  async #handle(route) {
    const request = route.request()
    const url = new URL(request.url())

    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 200, headers: CORS_HEADERS })
    }

    const response = this.#respond(request, url)
    if (!response) {
      this.unexpectedRequests.push(`${request.method()} ${request.url()} ${amzTarget(request)}`)
      return route.abort()
    }
    return route.fulfill({ ...response, headers: { ...CORS_HEADERS, ...response.headers } })
  }

  #respond(request, url) {
    switch (url.hostname) {
      case COGNITO_IDP_HOST:
        return respondCognitoIdp(request)
      case COGNITO_IDENTITY_HOST:
        return respondCognitoIdentity(request)
      case S3_HOST:
        return this.#respondS3(request, url)
    }
  }

  #respondS3(request, url) {
    const key = decodeURIComponent(url.pathname.slice(1))
    if (!key) {
      if (request.method() === 'GET' && url.searchParams.get('list-type') === '2') {
        return this.#listObjects(url.searchParams)
      }
      if (request.method() === 'POST' && url.searchParams.has('delete')) {
        return this.#deleteObjects(request.postData())
      }
      return undefined
    }

    switch (request.method()) {
      case 'PUT':
        this.#objects.set(key, {
          body: request.postDataBuffer() ?? Buffer.alloc(0),
          lastModified: new Date()
        })
        return { status: 200, headers: { etag: '"e2e"' } }
      case 'GET':
      case 'HEAD': {
        const object = this.#objects.get(key)
        if (!object) {
          return xml(404, '<Error><Code>NoSuchKey</Code><Message>Not Found</Message></Error>')
        }
        return {
          status: 200,
          contentType: 'application/octet-stream',
          headers: { etag: '"e2e"', 'last-modified': object.lastModified.toUTCString() },
          body: request.method() === 'GET' ? object.body : undefined
        }
      }
      case 'DELETE':
        this.#objects.delete(key)
        return { status: 204 }
    }
  }

  #deleteObjects(requestXml) {
    const keys = [...requestXml.matchAll(/<Key>(.*?)<\/Key>/g)].map(([, key]) => unescapeXml(key))
    keys.forEach((key) => this.#objects.delete(key))
    const deleted = keys.map((key) => `<Deleted><Key>${escapeXml(key)}</Key></Deleted>`)
    return xml(200, `<DeleteResult>${deleted.join('')}</DeleteResult>`)
  }

  #listObjects(params) {
    const prefix = params.get('prefix') ?? ''
    const urlEncoded = params.get('encoding-type') === 'url'
    const encode = urlEncoded ? encodeURIComponent : escapeXml
    const contents = [...this.#objects]
      .filter(([key]) => key.startsWith(prefix))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(
        ([key, { body, lastModified }]) =>
          `<Contents><Key>${encode(key)}</Key><LastModified>${lastModified.toISOString()}</LastModified>` +
          `<ETag>&quot;e2e&quot;</ETag><Size>${body.length}</Size><StorageClass>STANDARD</StorageClass></Contents>`
      )
    return xml(
      200,
      '<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
        `<Name>litedrive-e2e</Name><Prefix>${encode(prefix)}</Prefix>` +
        `<KeyCount>${contents.length}</KeyCount><MaxKeys>${params.get('max-keys') ?? 1000}</MaxKeys><IsTruncated>false</IsTruncated>` +
        (urlEncoded ? '<EncodingType>url</EncodingType>' : '') +
        `${contents.join('')}</ListBucketResult>`
    )
  }
}

function respondCognitoIdp(request) {
  const body = request.postDataJSON()
  switch (amzTarget(request)) {
    case 'AWSCognitoIdentityProviderService.InitiateAuth':
      if (body.AuthParameters.USERNAME !== TEST_USER.username) {
        return json(400, {
          __type: 'NotAuthorizedException',
          message: 'Incorrect username or password.'
        })
      }
      return json(200, {
        ChallengeName: 'PASSWORD_VERIFIER',
        ChallengeParameters: {
          USERNAME: TEST_USER.username,
          USER_ID_FOR_SRP: TEST_USER.username,
          SRP_B: 'ab'.repeat(384),
          SALT: 'cd'.repeat(16),
          SECRET_BLOCK: Buffer.from('e2e-secret-block').toString('base64')
        }
      })
    // パスワードの正しさは検証しない。SRPのサーバー側の計算は、このアプリではなくCognitoの責務のため
    case 'AWSCognitoIdentityProviderService.RespondToAuthChallenge':
      return json(200, {
        AuthenticationResult: {
          AccessToken: unsignedJwt({ token_use: 'access', username: TEST_USER.username }),
          IdToken: unsignedJwt({ token_use: 'id', 'cognito:username': TEST_USER.username }),
          RefreshToken: 'e2e-refresh-token',
          ExpiresIn: 3600,
          TokenType: 'Bearer'
        },
        ChallengeParameters: {}
      })
    case 'AWSCognitoIdentityProviderService.GetUser':
      return json(200, {
        Username: TEST_USER.username,
        UserAttributes: [
          { Name: 'sub', Value: 'e2e-sub' },
          { Name: 'email', Value: 'e2e@example.com' },
          { Name: 'email_verified', Value: 'true' }
        ]
      })
    case 'AWSCognitoIdentityProviderService.RevokeToken':
    case 'AWSCognitoIdentityProviderService.GlobalSignOut':
      return json(200, {})
  }
}

function respondCognitoIdentity(request) {
  const IdentityId = `${REGION}:11111111-1111-1111-1111-111111111111`
  switch (amzTarget(request)) {
    case 'AWSCognitoIdentityService.GetId':
      return json(200, { IdentityId })
    case 'AWSCognitoIdentityService.GetCredentialsForIdentity':
      return json(200, {
        IdentityId,
        Credentials: {
          AccessKeyId: 'e2e-access-key',
          SecretKey: 'e2e-secret-key',
          SessionToken: 'e2e-session-token',
          Expiration: Date.now() / 1000 + 3600
        }
      })
  }
}

function amzTarget(request) {
  return request.headers()['x-amz-target'] ?? ''
}

function unsignedJwt(claims) {
  const now = Math.floor(Date.now() / 1000)
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const iss = `https://${COGNITO_IDP_HOST}/${REGION}_e2eDummy`
  const payload = { iss, sub: 'e2e-sub', iat: now, auth_time: now, exp: now + 3600, ...claims }
  return `${encode({ alg: 'none' })}.${encode(payload)}.e2e`
}

function json(status, body) {
  return { status, contentType: 'application/x-amz-json-1.1', body: JSON.stringify(body) }
}

function xml(status, body) {
  return {
    status,
    contentType: 'application/xml',
    body: `<?xml version="1.0" encoding="UTF-8"?>${body}`
  }
}

function escapeXml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function unescapeXml(value) {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}
