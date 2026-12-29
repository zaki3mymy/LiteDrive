// aws-amplify 5 が既定で付けていたプレフィックス。変えると、保存済みのファイルを参照できなくなる
const PUBLIC_PREFIX = 'public/'

export function toStoragePath(objectKey) {
  return PUBLIC_PREFIX + objectKey
}

export function toObjectKey(storagePath) {
  return storagePath.slice(PUBLIC_PREFIX.length)
}
