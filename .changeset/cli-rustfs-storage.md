---
"@zaytra/cli": patch
---

The project template runs RustFS for S3-compatible storage and creates the `media` bucket with the
AWS CLI: MinIO no longer publishes the `minio/minio` and `minio/mc` images. Data lives in the
`s3-data` volume.
