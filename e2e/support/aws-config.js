// src/aws-exports.js を使わないのは、手元に実環境の設定があってもテストから接続させないため。
// 値はすべて架空のもの。
export default {
  aws_project_region: 'ap-northeast-1',
  aws_cognito_region: 'ap-northeast-1',
  aws_cognito_identity_pool_id: 'ap-northeast-1:00000000-0000-0000-0000-000000000000',
  aws_user_pools_id: 'ap-northeast-1_e2eDummy',
  aws_user_pools_web_client_id: 'e2e-dummy-client',
  aws_user_files_s3_bucket: 'litedrive-e2e',
  aws_user_files_s3_bucket_region: 'ap-northeast-1'
}
