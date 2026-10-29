# Endpoint coverage

Every operation in the Klaviyo OpenAPI spec (revision **2026-10-15**, 436 operations) is reachable through this CLI. Operations are either exposed through a dedicated, agent-ergonomic subcommand, surfaced inline by a related read (relationship-id endpoints), or reachable through the `klaviyo-axi api` raw escape hatch.

- **294** operations with dedicated subcommands
- **32** operations surfaced inline by parent reads (id lists, includes)
- **110** operations via the `api` escape hatch (or Klaviyo UI)

Column meanings: **surface** is the `klaviyo-axi` command (or `api` for the raw escape hatch). `inline:` entries mean the data is already part of another command's output.

## `accounts` (2 ops, 2 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/accounts` | `get_accounts` | `account` |
| `GET` | `/api/accounts/{id}` | `get_account` | `account` |

## `back-in-stock-subscriptions` (2 ops, 2 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/back-in-stock-subscriptions` | `create_back_in_stock_subscription` | `back-in-stock subscribe` |
| `POST` | `/client/back-in-stock-subscriptions` | `create_client_back_in_stock_subscription` | `client back-in-stock` |

## `billing-usage` (2 ops, 2 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/billing-usage` | `list_billing_usage` | `billing usage` |
| `GET` | `/api/billing-usage/{id}` | `get_billing_usage` | `billing usage get` |

## `brand-buttons` (5 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/brand-buttons` | `get_brand_buttons` | `brand buttons` |
| `POST` | `/api/brand-buttons` | `create_brand_button` | `brand buttons create` |
| `GET` | `/api/brand-buttons/{id}` | `get_brand_button` | `brand buttons get` |
| `PATCH` | `/api/brand-buttons/{id}` | `update_brand_button` | `brand buttons update` |
| `DELETE` | `/api/brand-buttons/{id}` | `delete_brand_button` | `brand buttons delete` |

## `brand-colors` (5 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/brand-colors` | `get_brand_colors` | `brand colors` |
| `POST` | `/api/brand-colors` | `create_brand_color` | `brand colors create` |
| `GET` | `/api/brand-colors/{id}` | `get_brand_color` | `brand colors get` |
| `PATCH` | `/api/brand-colors/{id}` | `update_brand_color` | `brand colors update` |
| `DELETE` | `/api/brand-colors/{id}` | `delete_brand_color` | `brand colors delete` |

## `brand-email-defaults` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/brand-email-defaults` | `get_brand_email_defaults` | `brand email-defaults` |
| `GET` | `/api/brand-email-defaults/{id}` | `get_brand_email_default` | `brand email-defaults get` |
| `PATCH` | `/api/brand-email-defaults/{id}` | `update_brand_email_default` | `brand email-defaults update` |

## `brand-logos` (5 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/brand-logos` | `get_brand_logos` | `brand logos` |
| `POST` | `/api/brand-logos` | `create_brand_logo` | `brand logos create` |
| `GET` | `/api/brand-logos/{id}` | `get_brand_logo` | `brand logos get` |
| `PATCH` | `/api/brand-logos/{id}` | `update_brand_logo` | `brand logos update` |
| `DELETE` | `/api/brand-logos/{id}` | `delete_brand_logo` | `brand logos delete` |

## `brand-social-groups` (5 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/brand-social-groups` | `get_brand_social_groups` | `brand social-groups` |
| `POST` | `/api/brand-social-groups` | `create_brand_social_group` | `brand social-groups create` |
| `GET` | `/api/brand-social-groups/{id}` | `get_brand_social_group` | `brand social-groups get` |
| `PATCH` | `/api/brand-social-groups/{id}` | `update_brand_social_group` | `brand social-groups update` |
| `DELETE` | `/api/brand-social-groups/{id}` | `delete_brand_social_group` | `brand social-groups delete` |

## `brand-voice` (2 ops, 2 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/brand-voice/{id}` | `get_brand_voice` | `brand voice get` |
| `PATCH` | `/api/brand-voice/{id}` | `update_brand_voice` | `brand voice update` |

## `campaign-audience-clone` (1 ops, 0 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/campaign-audience-clone` | `clone_campaign_audience` | `api` |

## `campaign-audiences` (8 ops, 0 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/campaign-audiences` | `create_campaign_audience` | `api` |
| `GET` | `/api/campaign-audiences/{id}` | `get_campaign_audience` | `api` |
| `PATCH` | `/api/campaign-audiences/{id}` | `update_campaign_audience` | `api` |
| `DELETE` | `/api/campaign-audiences/{id}` | `delete_campaign_audience` | `api` |
| `GET` | `/api/campaign-audiences/{id}/campaign` | `get_campaign_for_campaign_audience` | `api` |
| `GET` | `/api/campaign-audiences/{id}/campaign-messages` | `get_campaign_messages_for_campaign_audience` | `api` |
| `GET` | `/api/campaign-audiences/{id}/relationships/campaign` | `get_campaign_id_for_campaign_audience` | `api` |
| `GET` | `/api/campaign-audiences/{id}/relationships/campaign-messages` | `get_message_ids_for_campaign_audience` | `api` |

## `campaign-clone` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/campaign-clone` | `clone_campaign` | `campaigns clone` |

## `campaign-message-assign-template` (1 ops, 0 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/campaign-message-assign-template` | `assign_template_to_campaign_message` | `api` |

## `campaign-message-clone` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/campaign-message-clone` | `clone_campaign_message` | `campaigns message clone` |

## `campaign-message-schedule` (2 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/campaign-message-schedule` | `schedule_campaign_message` | `campaigns message schedule` |
| `PATCH` | `/api/campaign-message-schedule/{id}` | `update_campaign_message_schedule` | `api` |

## `campaign-messages` (18 ops, 4 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/campaign-messages` | `get_campaign_messages` | `campaigns messages` |
| `POST` | `/api/campaign-messages` | `create_campaign_message` | `api` |
| `GET` | `/api/campaign-messages/{id}` | `get_campaign_message` | `campaigns message get` |
| `PATCH` | `/api/campaign-messages/{id}` | `update_campaign_message` | `campaigns message update` |
| `DELETE` | `/api/campaign-messages/{id}` | `delete_campaign_message` | `campaigns message delete` |
| `GET` | `/api/campaign-messages/{id}/campaign` | `get_campaign_for_campaign_message` | `api` |
| `GET` | `/api/campaign-messages/{id}/campaign-audience` | `get_audience_for_campaign_message` | `api` |
| `GET` | `/api/campaign-messages/{id}/campaign-variations` | `get_variations_for_campaign_message` | `inline:campaigns message get` |
| `GET` | `/api/campaign-messages/{id}/image` | `get_image_for_campaign_message` | `api` |
| `GET` | `/api/campaign-messages/{id}/relationships/campaign` | `get_campaign_id_for_campaign_message` | `api` |
| `GET` | `/api/campaign-messages/{id}/relationships/campaign-audience` | `get_audience_id_for_campaign_message` | `api` |
| `GET` | `/api/campaign-messages/{id}/relationships/campaign-variations` | `get_variation_ids_for_campaign_message` | `inline:campaigns message get` |
| `GET` | `/api/campaign-messages/{id}/relationships/image` | `get_image_id_for_campaign_message` | `api` |
| `PATCH` | `/api/campaign-messages/{id}/relationships/image` | `update_image_for_campaign_message` | `api` |
| `GET` | `/api/campaign-messages/{id}/relationships/tags` | `get_tag_ids_for_campaign_message` | `api` |
| `GET` | `/api/campaign-messages/{id}/relationships/template` | `get_template_id_for_campaign_message` | `api` |
| `GET` | `/api/campaign-messages/{id}/tags` | `get_tags_for_campaign_message` | `api` |
| `GET` | `/api/campaign-messages/{id}/template` | `get_template_for_campaign_message` | `api` |

## `campaign-recipient-estimation-jobs` (2 ops, 2 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/campaign-recipient-estimation-jobs` | `refresh_campaign_recipient_estimation` | `campaigns estimate refresh` |
| `GET` | `/api/campaign-recipient-estimation-jobs/{id}` | `get_campaign_recipient_estimation_job` | `campaigns estimate refresh (poll)` |

## `campaign-recipient-estimations` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/campaign-recipient-estimations/{id}` | `get_campaign_recipient_estimation` | `campaigns estimate` |

## `campaign-send-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/campaign-send-jobs` | `send_campaign` | `campaigns send` |
| `GET` | `/api/campaign-send-jobs/{id}` | `get_campaign_send_job` | `campaigns send-job` |
| `PATCH` | `/api/campaign-send-jobs/{id}` | `cancel_campaign_send` | `campaigns cancel` |

## `campaign-values-reports` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/campaign-values-reports` | `query_campaign_values` | `campaigns report` |

## `campaign-variations` (10 ops, 0 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/campaign-variations` | `create_campaign_variation` | `api` |
| `GET` | `/api/campaign-variations/{id}` | `get_campaign_variation` | `api` |
| `PATCH` | `/api/campaign-variations/{id}` | `update_campaign_variation` | `api` |
| `DELETE` | `/api/campaign-variations/{id}` | `delete_campaign_variation` | `api` |
| `GET` | `/api/campaign-variations/{id}/campaign-message` | `get_message_for_campaign_variation` | `api` |
| `GET` | `/api/campaign-variations/{id}/image` | `get_image_for_campaign_variation` | `api` |
| `GET` | `/api/campaign-variations/{id}/relationships/campaign-message` | `get_message_id_for_campaign_variation` | `api` |
| `GET` | `/api/campaign-variations/{id}/relationships/image` | `get_image_id_for_campaign_variation` | `api` |
| `GET` | `/api/campaign-variations/{id}/relationships/translation` | `get_translation_id_for_campaign_variation` | `api` |
| `GET` | `/api/campaign-variations/{id}/translation` | `get_translation_for_campaign_variation` | `api` |

## `campaigns` (11 ops, 6 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/campaigns` | `get_campaigns` | `campaigns list` |
| `POST` | `/api/campaigns` | `create_campaign` | `api` |
| `GET` | `/api/campaigns/{id}` | `get_campaign` | `campaigns get` |
| `PATCH` | `/api/campaigns/{id}` | `update_campaign` | `campaigns update` |
| `DELETE` | `/api/campaigns/{id}` | `delete_campaign` | `campaigns delete` |
| `GET` | `/api/campaigns/{id}/campaign-audiences` | `get_campaign_audiences_for_campaign` | `api` |
| `GET` | `/api/campaigns/{id}/campaign-messages` | `get_messages_for_campaign` | `campaigns messages` |
| `GET` | `/api/campaigns/{id}/relationships/campaign-audiences` | `get_audience_ids_for_campaign` | `api` |
| `GET` | `/api/campaigns/{id}/relationships/campaign-messages` | `get_message_ids_for_campaign` | `inline:campaigns messages` |
| `GET` | `/api/campaigns/{id}/relationships/tags` | `get_tag_ids_for_campaign` | `inline:campaigns get` |
| `GET` | `/api/campaigns/{id}/tags` | `get_tags_for_campaign` | `campaigns tags` |

## `catalog-categories` (10 ops, 9 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-categories` | `get_catalog_categories` | `catalog categories` |
| `POST` | `/api/catalog-categories` | `create_catalog_category` | `catalog category create` |
| `GET` | `/api/catalog-categories/{id}` | `get_catalog_category` | `catalog category get` |
| `PATCH` | `/api/catalog-categories/{id}` | `update_catalog_category` | `catalog category update` |
| `DELETE` | `/api/catalog-categories/{id}` | `delete_catalog_category` | `catalog category delete` |
| `GET` | `/api/catalog-categories/{id}/items` | `get_items_for_catalog_category` | `catalog category items` |
| `GET` | `/api/catalog-categories/{id}/relationships/items` | `get_item_ids_for_catalog_category` | `api` |
| `POST` | `/api/catalog-categories/{id}/relationships/items` | `add_items_to_catalog_category` | `catalog category items add` |
| `PATCH` | `/api/catalog-categories/{id}/relationships/items` | `update_items_for_catalog_category` | `catalog category items set` |
| `DELETE` | `/api/catalog-categories/{id}/relationships/items` | `remove_items_from_catalog_category` | `catalog category items remove` |

## `catalog-category-bulk-create-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-category-bulk-create-jobs` | `get_bulk_create_categories_jobs` | `catalog jobs list` |
| `POST` | `/api/catalog-category-bulk-create-jobs` | `bulk_create_catalog_categories` | `catalog bulk create-categories` |
| `GET` | `/api/catalog-category-bulk-create-jobs/{job_id}` | `get_bulk_create_categories_job` | `catalog jobs get` |

## `catalog-category-bulk-delete-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-category-bulk-delete-jobs` | `get_bulk_delete_categories_jobs` | `catalog jobs list` |
| `POST` | `/api/catalog-category-bulk-delete-jobs` | `bulk_delete_catalog_categories` | `catalog bulk delete-categories` |
| `GET` | `/api/catalog-category-bulk-delete-jobs/{job_id}` | `get_bulk_delete_categories_job` | `catalog jobs get` |

## `catalog-category-bulk-update-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-category-bulk-update-jobs` | `get_bulk_update_categories_jobs` | `catalog jobs list` |
| `POST` | `/api/catalog-category-bulk-update-jobs` | `bulk_update_catalog_categories` | `catalog bulk update-categories` |
| `GET` | `/api/catalog-category-bulk-update-jobs/{job_id}` | `get_bulk_update_categories_job` | `catalog jobs get` |

## `catalog-item-bulk-create-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-item-bulk-create-jobs` | `get_bulk_create_catalog_items_jobs` | `catalog jobs list` |
| `POST` | `/api/catalog-item-bulk-create-jobs` | `bulk_create_catalog_items` | `catalog bulk create-items` |
| `GET` | `/api/catalog-item-bulk-create-jobs/{job_id}` | `get_bulk_create_catalog_items_job` | `catalog jobs get` |

## `catalog-item-bulk-delete-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-item-bulk-delete-jobs` | `get_bulk_delete_catalog_items_jobs` | `catalog jobs list` |
| `POST` | `/api/catalog-item-bulk-delete-jobs` | `bulk_delete_catalog_items` | `catalog bulk delete-items` |
| `GET` | `/api/catalog-item-bulk-delete-jobs/{job_id}` | `get_bulk_delete_catalog_items_job` | `catalog jobs get` |

## `catalog-item-bulk-update-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-item-bulk-update-jobs` | `get_bulk_update_catalog_items_jobs` | `catalog jobs list` |
| `POST` | `/api/catalog-item-bulk-update-jobs` | `bulk_update_catalog_items` | `catalog bulk update-items` |
| `GET` | `/api/catalog-item-bulk-update-jobs/{job_id}` | `get_bulk_update_catalog_items_job` | `catalog jobs get` |

## `catalog-items` (12 ops, 10 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-items` | `get_catalog_items` | `catalog items` |
| `POST` | `/api/catalog-items` | `create_catalog_item` | `catalog item create` |
| `GET` | `/api/catalog-items/{id}` | `get_catalog_item` | `catalog item get` |
| `PATCH` | `/api/catalog-items/{id}` | `update_catalog_item` | `catalog item update` |
| `DELETE` | `/api/catalog-items/{id}` | `delete_catalog_item` | `catalog item delete` |
| `GET` | `/api/catalog-items/{id}/categories` | `get_categories_for_catalog_item` | `catalog item categories` |
| `GET` | `/api/catalog-items/{id}/relationships/categories` | `get_category_ids_for_catalog_item` | `api` |
| `POST` | `/api/catalog-items/{id}/relationships/categories` | `add_categories_to_catalog_item` | `catalog item categories add` |
| `PATCH` | `/api/catalog-items/{id}/relationships/categories` | `update_categories_for_catalog_item` | `catalog item categories set` |
| `DELETE` | `/api/catalog-items/{id}/relationships/categories` | `remove_categories_from_catalog_item` | `catalog item categories remove` |
| `GET` | `/api/catalog-items/{id}/relationships/variants` | `get_variant_ids_for_catalog_item` | `inline:catalog item variants` |
| `GET` | `/api/catalog-items/{id}/variants` | `get_variants_for_catalog_item` | `catalog item variants` |

## `catalog-variant-bulk-create-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-variant-bulk-create-jobs` | `get_bulk_create_variants_jobs` | `catalog jobs list` |
| `POST` | `/api/catalog-variant-bulk-create-jobs` | `bulk_create_catalog_variants` | `catalog bulk create-variants` |
| `GET` | `/api/catalog-variant-bulk-create-jobs/{job_id}` | `get_bulk_create_variants_job` | `catalog jobs get` |

## `catalog-variant-bulk-delete-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-variant-bulk-delete-jobs` | `get_bulk_delete_variants_jobs` | `catalog jobs list` |
| `POST` | `/api/catalog-variant-bulk-delete-jobs` | `bulk_delete_catalog_variants` | `catalog bulk delete-variants` |
| `GET` | `/api/catalog-variant-bulk-delete-jobs/{job_id}` | `get_bulk_delete_variants_job` | `catalog jobs get` |

## `catalog-variant-bulk-update-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-variant-bulk-update-jobs` | `get_bulk_update_variants_jobs` | `catalog jobs list` |
| `POST` | `/api/catalog-variant-bulk-update-jobs` | `bulk_update_catalog_variants` | `catalog bulk update-variants` |
| `GET` | `/api/catalog-variant-bulk-update-jobs/{job_id}` | `get_bulk_update_variants_job` | `catalog jobs get` |

## `catalog-variants` (5 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/catalog-variants` | `get_catalog_variants` | `catalog variants` |
| `POST` | `/api/catalog-variants` | `create_catalog_variant` | `catalog variant create` |
| `GET` | `/api/catalog-variants/{id}` | `get_catalog_variant` | `catalog variant get` |
| `PATCH` | `/api/catalog-variants/{id}` | `update_catalog_variant` | `catalog variant update` |
| `DELETE` | `/api/catalog-variants/{id}` | `delete_catalog_variant` | `catalog variant delete` |

## `conversation-messages` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/conversation-messages` | `create_conversation_message` | `conversations message` |

## `coupon-code-bulk-create-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/coupon-code-bulk-create-jobs` | `get_bulk_create_coupon_code_jobs` | `coupons jobs` |
| `POST` | `/api/coupon-code-bulk-create-jobs` | `bulk_create_coupon_codes` | `coupons codes bulk-create` |
| `GET` | `/api/coupon-code-bulk-create-jobs/{job_id}` | `get_bulk_create_coupon_codes_job` | `coupons jobs get` |

## `coupon-codes` (7 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/coupon-codes` | `get_coupon_codes` | `coupons codes` |
| `POST` | `/api/coupon-codes` | `create_coupon_code` | `coupons code create` |
| `GET` | `/api/coupon-codes/{id}` | `get_coupon_code` | `coupons code get` |
| `PATCH` | `/api/coupon-codes/{id}` | `update_coupon_code` | `coupons code update` |
| `DELETE` | `/api/coupon-codes/{id}` | `delete_coupon_code` | `coupons code delete` |
| `GET` | `/api/coupon-codes/{id}/coupon` | `get_coupon_for_coupon_code` | `api` |
| `GET` | `/api/coupon-codes/{id}/relationships/coupon` | `get_coupon_id_for_coupon_code` | `inline:coupons codes rows` |

## `coupons` (7 ops, 6 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/coupons` | `get_coupons` | `coupons list` |
| `POST` | `/api/coupons` | `create_coupon` | `coupons create` |
| `GET` | `/api/coupons/{id}` | `get_coupon` | `coupons get` |
| `PATCH` | `/api/coupons/{id}` | `update_coupon` | `coupons update` |
| `DELETE` | `/api/coupons/{id}` | `delete_coupon` | `coupons delete` |
| `GET` | `/api/coupons/{id}/coupon-codes` | `get_coupon_codes_for_coupon` | `coupons codes` |
| `GET` | `/api/coupons/{id}/relationships/coupon-codes` | `get_coupon_code_ids_for_coupon` | `inline:coupons codes` |

## `custom-metrics` (7 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/custom-metrics` | `get_custom_metrics` | `metrics custom list` |
| `POST` | `/api/custom-metrics` | `create_custom_metric` | `metrics custom create` |
| `GET` | `/api/custom-metrics/{id}` | `get_custom_metric` | `metrics custom get` |
| `PATCH` | `/api/custom-metrics/{id}` | `update_custom_metric` | `metrics custom update` |
| `DELETE` | `/api/custom-metrics/{id}` | `delete_custom_metric` | `metrics custom delete` |
| `GET` | `/api/custom-metrics/{id}/metrics` | `get_metrics_for_custom_metric` | `api` |
| `GET` | `/api/custom-metrics/{id}/relationships/metrics` | `get_metric_ids_for_custom_metric` | `api` |

## `data-privacy-deletion-jobs` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/data-privacy-deletion-jobs` | `request_profile_deletion` | `privacy delete` |

## `data-source-record-bulk-create-jobs` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/data-source-record-bulk-create-jobs` | `bulk_create_data_source_records` | `data-sources records bulk-create` |

## `data-source-record-create-jobs` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/data-source-record-create-jobs` | `create_data_source_record` | `data-sources record create` |

## `data-sources` (4 ops, 4 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/data-sources` | `get_data_sources` | `data-sources list` |
| `POST` | `/api/data-sources` | `create_data_source` | `data-sources create` |
| `GET` | `/api/data-sources/{id}` | `get_data_source` | `data-sources get` |
| `DELETE` | `/api/data-sources/{id}` | `delete_data_source` | `data-sources delete` |

## `event-bulk-create` (1 ops, 0 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/client/event-bulk-create` | `bulk_create_client_events` | `api (client/*)` |

## `event-bulk-create-jobs` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/event-bulk-create-jobs` | `bulk_create_events` | `events bulk-create` |

## `events` (8 ops, 4 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/events` | `get_events` | `events list` |
| `POST` | `/api/events` | `create_event` | `events create` |
| `GET` | `/api/events/{id}` | `get_event` | `events get` |
| `GET` | `/api/events/{id}/metric` | `get_metric_for_event` | `inline:events list/get (--include metric)` |
| `GET` | `/api/events/{id}/profile` | `get_profile_for_event` | `inline:events list/get (--include profile)` |
| `GET` | `/api/events/{id}/relationships/metric` | `get_metric_id_for_event` | `inline:events rows` |
| `GET` | `/api/events/{id}/relationships/profile` | `get_profile_id_for_event` | `inline:events rows` |
| `POST` | `/client/events` | `create_client_event` | `client event` |

## `flow-actions` (8 ops, 4 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/flow-actions` | `create_flow_action` | `api` |
| `GET` | `/api/flow-actions/{id}` | `get_flow_action` | `flows action get` |
| `PATCH` | `/api/flow-actions/{id}` | `update_flow_action` | `flows action update` |
| `DELETE` | `/api/flow-actions/{id}` | `delete_flow_action` | `flows action delete` |
| `GET` | `/api/flow-actions/{id}/flow` | `get_flow_for_flow_action` | `api` |
| `GET` | `/api/flow-actions/{id}/flow-messages` | `get_flow_action_messages` | `flows messages` |
| `GET` | `/api/flow-actions/{id}/relationships/flow` | `get_flow_id_for_flow_action` | `api` |
| `GET` | `/api/flow-actions/{id}/relationships/flow-messages` | `get_message_ids_for_flow_action` | `inline:flows messages` |

## `flow-messages` (5 ops, 2 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/flow-messages/{id}` | `get_flow_message` | `flows message get` |
| `GET` | `/api/flow-messages/{id}/flow-action` | `get_action_for_flow_message` | `api` |
| `GET` | `/api/flow-messages/{id}/relationships/flow-action` | `get_action_id_for_flow_message` | `api` |
| `GET` | `/api/flow-messages/{id}/relationships/template` | `get_template_id_for_flow_message` | `api` |
| `GET` | `/api/flow-messages/{id}/template` | `get_template_for_flow_message` | `flows message get` |

## `flow-series-reports` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/flow-series-reports` | `query_flow_series` | `flows series` |

## `flow-values-reports` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/flow-values-reports` | `query_flow_values` | `flows report` |

## `flows` (9 ops, 6 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/flows` | `get_flows` | `flows list` |
| `POST` | `/api/flows` | `create_flow` | `api` |
| `GET` | `/api/flows/{id}` | `get_flow` | `flows get` |
| `PATCH` | `/api/flows/{id}` | `update_flow` | `flows update` |
| `DELETE` | `/api/flows/{id}` | `delete_flow` | `flows delete` |
| `GET` | `/api/flows/{id}/flow-actions` | `get_actions_for_flow` | `flows actions` |
| `GET` | `/api/flows/{id}/relationships/flow-actions` | `get_action_ids_for_flow` | `inline:flows actions` |
| `GET` | `/api/flows/{id}/relationships/tags` | `get_tag_ids_for_flow` | `inline:flows get` |
| `GET` | `/api/flows/{id}/tags` | `get_tags_for_flow` | `flows tags` |

## `form-publish-jobs` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/form-publish-jobs` | `publish_form` | `forms publish` |

## `form-series-reports` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/form-series-reports` | `query_form_series` | `forms series` |

## `form-unpublish-jobs` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/form-unpublish-jobs` | `unpublish_form` | `forms unpublish` |

## `form-values-reports` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/form-values-reports` | `query_form_values` | `forms report` |

## `form-versions` (3 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/form-versions/{id}` | `get_form_version` | `forms version get` |
| `GET` | `/api/form-versions/{id}/form` | `get_form_for_form_version` | `api` |
| `GET` | `/api/form-versions/{id}/relationships/form` | `get_form_id_for_form_version` | `api` |

## `forms` (7 ops, 6 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/forms` | `get_forms` | `forms list` |
| `POST` | `/api/forms` | `create_form` | `forms create` |
| `GET` | `/api/forms/{id}` | `get_form` | `forms get` |
| `PATCH` | `/api/forms/{id}` | `update_form` | `forms update` |
| `DELETE` | `/api/forms/{id}` | `delete_form` | `forms delete` |
| `GET` | `/api/forms/{id}/form-versions` | `get_versions_for_form` | `forms versions` |
| `GET` | `/api/forms/{id}/relationships/form-versions` | `get_version_ids_for_form` | `inline:forms versions` |

## `geofences` (1 ops, 0 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/client/geofences` | `get_client_geofences` | `api (client/*)` |

## `image-upload` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/image-upload` | `upload_image_from_file` | `ui-only (multipart file upload)` |

## `images` (4 ops, 4 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/images` | `get_images` | `images list` |
| `POST` | `/api/images` | `upload_image_from_url` | `images upload-url` |
| `GET` | `/api/images/{id}` | `get_image` | `images get` |
| `PATCH` | `/api/images/{id}` | `update_image` | `images update` |

## `ip-allowlists` (1 ops, 0 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/client/ip-allowlists/{id}` | `get_client_ip_allowlist` | `api (client/*)` |

## `lists` (13 ops, 10 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/lists` | `get_lists` | `lists list` |
| `POST` | `/api/lists` | `create_list` | `lists create` |
| `GET` | `/api/lists/{id}` | `get_list` | `lists get` |
| `PATCH` | `/api/lists/{id}` | `update_list` | `lists update` |
| `DELETE` | `/api/lists/{id}` | `delete_list` | `lists delete` |
| `GET` | `/api/lists/{id}/flow-triggers` | `get_flows_triggered_by_list` | `lists flows` |
| `GET` | `/api/lists/{id}/profiles` | `get_profiles_for_list` | `lists profiles` |
| `GET` | `/api/lists/{id}/relationships/flow-triggers` | `get_ids_for_flows_triggered_by_list` | `inline:lists flows` |
| `GET` | `/api/lists/{id}/relationships/profiles` | `get_profile_ids_for_list` | `api` |
| `POST` | `/api/lists/{id}/relationships/profiles` | `add_profiles_to_list` | `lists add` |
| `DELETE` | `/api/lists/{id}/relationships/profiles` | `remove_profiles_from_list` | `lists remove` |
| `GET` | `/api/lists/{id}/relationships/tags` | `get_tag_ids_for_list` | `inline:lists get` |
| `GET` | `/api/lists/{id}/tags` | `get_tags_for_list` | `lists tags` |

## `mapped-metrics` (7 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/mapped-metrics` | `get_mapped_metrics` | `metrics mapped list` |
| `GET` | `/api/mapped-metrics/{id}` | `get_mapped_metric` | `metrics mapped get` |
| `PATCH` | `/api/mapped-metrics/{id}` | `update_mapped_metric` | `metrics mapped update` |
| `GET` | `/api/mapped-metrics/{id}/custom-metric` | `get_custom_metric_for_mapped_metric` | `api` |
| `GET` | `/api/mapped-metrics/{id}/metric` | `get_metric_for_mapped_metric` | `api` |
| `GET` | `/api/mapped-metrics/{id}/relationships/custom-metric` | `get_custom_metric_id_for_mapped_metric` | `api` |
| `GET` | `/api/mapped-metrics/{id}/relationships/metric` | `get_metric_id_for_mapped_metric` | `api` |

## `metric-aggregates` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/metric-aggregates` | `query_metric_aggregates` | `metrics report` |

## `metric-properties` (3 ops, 0 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/metric-properties/{id}` | `get_metric_property` | `api` |
| `GET` | `/api/metric-properties/{id}/metric` | `get_metric_for_metric_property` | `api` |
| `GET` | `/api/metric-properties/{id}/relationships/metric` | `get_metric_id_for_metric_property` | `api` |

## `metrics` (6 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/metrics` | `get_metrics` | `metrics list` |
| `GET` | `/api/metrics/{id}` | `get_metric` | `metrics get` |
| `GET` | `/api/metrics/{id}/flow-triggers` | `get_flows_triggered_by_metric` | `api` |
| `GET` | `/api/metrics/{id}/metric-properties` | `get_properties_for_metric` | `metrics properties` |
| `GET` | `/api/metrics/{id}/relationships/flow-triggers` | `get_ids_for_flows_triggered_by_metric` | `api` |
| `GET` | `/api/metrics/{id}/relationships/metric-properties` | `get_property_ids_for_metric` | `inline:metrics properties` |

## `object-record-bulk-delete-jobs` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/object-record-bulk-delete-jobs` | `bulk_delete_object_records` | `objects record bulk-delete` |

## `object-records` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/object-records/{id}` | `get_object_record` | `objects record get` |

## `object-schemas` (13 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/object-schemas` | `create_object_schema` | `api` |
| `GET` | `/api/object-schemas/{id}` | `get_object_schema` | `objects schema get` |
| `PATCH` | `/api/object-schemas/{id}` | `update_object_schema` | `objects schema update` |
| `GET` | `/api/object-schemas/{id}/relationships/object-schemas` | `get_object_schema_relationships` | `api` |
| `POST` | `/api/object-schemas/{id}/relationships/object-schemas` | `create_object_schema_relationship` | `objects schema relationship add` |
| `PATCH` | `/api/object-schemas/{id}/relationships/object-schemas` | `update_object_schema_relationship` | `objects schema relationship set` |
| `DELETE` | `/api/object-schemas/{id}/relationships/object-schemas` | `delete_object_schema_relationship` | `objects schema relationship remove` |
| `GET` | `/api/object-schemas/{id}/relationships/profile-object-schemas` | `get_profile_schema_relationships` | `api` |
| `POST` | `/api/object-schemas/{id}/relationships/profile-object-schemas` | `create_profile_schema_relationship` | `api` |
| `PATCH` | `/api/object-schemas/{id}/relationships/profile-object-schemas` | `update_profile_schema_relationship` | `api` |
| `DELETE` | `/api/object-schemas/{id}/relationships/profile-object-schemas` | `delete_profile_schema_relationship` | `api` |
| `GET` | `/api/object-schemas/{id}/relationships/source-mapping` | `get_source_mapping_id_for_object_schema` | `api` |
| `GET` | `/api/object-schemas/{id}/source-mapping` | `get_source_mapping_for_object_schema` | `api` |

## `object-types` (16 ops, 9 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/object-types` | `get_object_types` | `objects types` |
| `POST` | `/api/object-types` | `create_object_type` | `objects type create` |
| `GET` | `/api/object-types/{id}` | `get_object_type` | `objects type get` |
| `DELETE` | `/api/object-types/{id}` | `delete_object_type` | `objects type delete` |
| `GET` | `/api/object-types/{id}/current-schema` | `get_current_schema_for_object_type` | `objects type schema` |
| `GET` | `/api/object-types/{id}/draft-schema` | `get_draft_schema_for_object_type` | `objects type draft-schema` |
| `GET` | `/api/object-types/{id}/object-ingestion-logs` | `get_ingestion_logs_for_object_type` | `objects type logs` |
| `GET` | `/api/object-types/{id}/object-records` | `get_records_for_object_type` | `objects type records` |
| `GET` | `/api/object-types/{id}/relationships/current-schema` | `get_current_schema_id_for_object_type` | `api` |
| `GET` | `/api/object-types/{id}/relationships/draft-schema` | `get_draft_schema_id_for_object_type` | `api` |
| `GET` | `/api/object-types/{id}/relationships/object-ingestion-logs` | `get_ingestion_log_ids_for_object_type` | `api` |
| `GET` | `/api/object-types/{id}/relationships/object-records` | `get_record_ids_for_object_type` | `api` |
| `GET` | `/api/object-types/{id}/relationships/object-types` | `get_object_type_relationships` | `api` |
| `GET` | `/api/object-types/{id}/relationships/profile-object-types` | `get_profile_type_relationships` | `api` |
| `GET` | `/api/object-types/{id}/relationships/schema-versions` | `get_schema_version_ids_for_object_type` | `api` |
| `GET` | `/api/object-types/{id}/schema-versions` | `get_schema_versions_for_object_type` | `objects type schema-versions` |

## `profile-bulk-import-jobs` (8 ops, 4 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/profile-bulk-import-jobs` | `get_bulk_import_profiles_jobs` | `profiles import-jobs list` |
| `POST` | `/api/profile-bulk-import-jobs` | `bulk_import_profiles` | `profiles bulk-import` |
| `GET` | `/api/profile-bulk-import-jobs/{id}/import-errors` | `get_errors_for_bulk_import_profiles_job` | `profiles import-jobs errors` |
| `GET` | `/api/profile-bulk-import-jobs/{id}/lists` | `get_list_for_bulk_import_profiles_job` | `api` |
| `GET` | `/api/profile-bulk-import-jobs/{id}/profiles` | `get_profiles_for_bulk_import_profiles_job` | `api` |
| `GET` | `/api/profile-bulk-import-jobs/{id}/relationships/lists` | `get_list_ids_for_bulk_import_profiles_job` | `inline:import-jobs` |
| `GET` | `/api/profile-bulk-import-jobs/{id}/relationships/profiles` | `get_profile_ids_for_bulk_import_profiles_job` | `inline:import-jobs` |
| `GET` | `/api/profile-bulk-import-jobs/{job_id}` | `get_bulk_import_profiles_job` | `profiles import-jobs get` |

## `profile-import` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/profile-import` | `create_or_update_profile` | `profiles upsert` |

## `profile-merge` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/profile-merge` | `merge_profiles` | `profiles merge` |

## `profile-subscription-bulk-create-jobs` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/profile-subscription-bulk-create-jobs` | `bulk_subscribe_profiles` | `profiles subscribe` |

## `profile-subscription-bulk-delete-jobs` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/profile-subscription-bulk-delete-jobs` | `bulk_unsubscribe_profiles` | `profiles unsubscribe` |

## `profile-suppression-bulk-create-jobs` (3 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/profile-suppression-bulk-create-jobs` | `get_bulk_suppress_profiles_jobs` | `api` |
| `POST` | `/api/profile-suppression-bulk-create-jobs` | `bulk_suppress_profiles` | `profiles suppress` |
| `GET` | `/api/profile-suppression-bulk-create-jobs/{job_id}` | `get_bulk_suppress_profiles_job` | `api` |

## `profile-suppression-bulk-delete-jobs` (3 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/profile-suppression-bulk-delete-jobs` | `get_bulk_unsuppress_profiles_jobs` | `api` |
| `POST` | `/api/profile-suppression-bulk-delete-jobs` | `bulk_unsuppress_profiles` | `profiles unsuppress` |
| `GET` | `/api/profile-suppression-bulk-delete-jobs/{job_id}` | `get_bulk_unsuppress_profiles_job` | `api` |

## `profiles` (15 ops, 9 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/profiles` | `get_profiles` | `profiles list` |
| `POST` | `/api/profiles` | `create_profile` | `profiles create` |
| `GET` | `/api/profiles/{id}` | `get_profile` | `profiles get` |
| `PATCH` | `/api/profiles/{id}` | `update_profile` | `profiles update` |
| `GET` | `/api/profiles/{id}/conversation` | `get_conversation_for_profile` | `api` |
| `GET` | `/api/profiles/{id}/conversations` | `get_conversations_for_profile` | `profiles conversations` |
| `GET` | `/api/profiles/{id}/lists` | `get_lists_for_profile` | `profiles lists` |
| `GET` | `/api/profiles/{id}/push-tokens` | `get_push_tokens_for_profile` | `profiles push-tokens` |
| `GET` | `/api/profiles/{id}/relationships/conversation` | `get_conversation_id_for_profile` | `api` |
| `GET` | `/api/profiles/{id}/relationships/conversations` | `get_conversation_ids_for_profile` | `inline:profiles get` |
| `GET` | `/api/profiles/{id}/relationships/lists` | `get_list_ids_for_profile` | `inline:profiles get` |
| `GET` | `/api/profiles/{id}/relationships/push-tokens` | `get_push_token_ids_for_profile` | `inline:profiles get` |
| `GET` | `/api/profiles/{id}/relationships/segments` | `get_segment_ids_for_profile` | `inline:profiles get` |
| `GET` | `/api/profiles/{id}/segments` | `get_segments_for_profile` | `profiles segments` |
| `POST` | `/client/profiles` | `create_client_profile` | `client profile` |

## `push-token-unregister` (1 ops, 0 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/client/push-token-unregister` | `unregister_client_push_token` | `api (client/*)` |

## `push-tokens` (7 ops, 4 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/push-tokens` | `get_push_tokens` | `push-tokens list` |
| `POST` | `/api/push-tokens` | `create_push_token` | `push-tokens create` |
| `GET` | `/api/push-tokens/{id}` | `get_push_token` | `push-tokens get` |
| `DELETE` | `/api/push-tokens/{id}` | `delete_push_token` | `push-tokens delete` |
| `GET` | `/api/push-tokens/{id}/profile` | `get_profile_for_push_token` | `api` |
| `GET` | `/api/push-tokens/{id}/relationships/profile` | `get_profile_id_for_push_token` | `api` |
| `POST` | `/client/push-tokens` | `create_client_push_token` | `api (client/*)` |

## `review-values-reports` (1 ops, 0 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/client/review-values-reports` | `get_client_review_values_reports` | `api (client/*)` |

## `reviews` (5 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/reviews` | `get_reviews` | `reviews list` |
| `GET` | `/api/reviews/{id}` | `get_review` | `reviews get` |
| `PATCH` | `/api/reviews/{id}` | `update_review` | `reviews update` |
| `GET` | `/client/reviews` | `get_client_reviews` | `api (client/*)` |
| `POST` | `/client/reviews` | `create_client_review` | `api (client/*)` |

## `segment-series-reports` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/segment-series-reports` | `query_segment_series` | `segments series` |

## `segment-values-reports` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/segment-values-reports` | `query_segment_values` | `segments report` |

## `segments` (11 ops, 8 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/segments` | `get_segments` | `segments list` |
| `POST` | `/api/segments` | `create_segment` | `segments create` |
| `GET` | `/api/segments/{id}` | `get_segment` | `segments get` |
| `PATCH` | `/api/segments/{id}` | `update_segment` | `segments update` |
| `DELETE` | `/api/segments/{id}` | `delete_segment` | `segments delete` |
| `GET` | `/api/segments/{id}/flow-triggers` | `get_flows_triggered_by_segment` | `segments flows` |
| `GET` | `/api/segments/{id}/profiles` | `get_profiles_for_segment` | `segments profiles` |
| `GET` | `/api/segments/{id}/relationships/flow-triggers` | `get_ids_for_flows_triggered_by_segment` | `inline:segments flows` |
| `GET` | `/api/segments/{id}/relationships/profiles` | `get_profile_ids_for_segment` | `api` |
| `GET` | `/api/segments/{id}/relationships/tags` | `get_tag_ids_for_segment` | `inline:segments get` |
| `GET` | `/api/segments/{id}/tags` | `get_tags_for_segment` | `segments tags` |

## `source-mappings` (2 ops, 0 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/source-mappings/{id}` | `get_source_mapping` | `api` |
| `PATCH` | `/api/source-mappings/{id}` | `update_source_mapping` | `api` |

## `subscriptions` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/client/subscriptions` | `create_client_subscription` | `client subscribe` |

## `tag-groups` (7 ops, 6 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/tag-groups` | `get_tag_groups` | `tags groups` |
| `POST` | `/api/tag-groups` | `create_tag_group` | `tags group create` |
| `GET` | `/api/tag-groups/{id}` | `get_tag_group` | `tags group get` |
| `PATCH` | `/api/tag-groups/{id}` | `update_tag_group` | `tags group update` |
| `DELETE` | `/api/tag-groups/{id}` | `delete_tag_group` | `tags group delete` |
| `GET` | `/api/tag-groups/{id}/relationships/tags` | `get_tag_ids_for_tag_group` | `inline:tags group tags` |
| `GET` | `/api/tag-groups/{id}/tags` | `get_tags_for_tag_group` | `tags group tags` |

## `tags` (19 ops, 13 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/tags` | `get_tags` | `tags list` |
| `POST` | `/api/tags` | `create_tag` | `tags create` |
| `GET` | `/api/tags/{id}` | `get_tag` | `tags get` |
| `PATCH` | `/api/tags/{id}` | `update_tag` | `tags update` |
| `DELETE` | `/api/tags/{id}` | `delete_tag` | `tags delete` |
| `GET` | `/api/tags/{id}/relationships/campaigns` | `get_campaign_ids_for_tag` | `inline:tags tagged` |
| `POST` | `/api/tags/{id}/relationships/campaigns` | `tag_campaigns` | `tags apply` |
| `DELETE` | `/api/tags/{id}/relationships/campaigns` | `remove_tag_from_campaigns` | `tags remove` |
| `GET` | `/api/tags/{id}/relationships/flows` | `get_flow_ids_for_tag` | `inline:tags tagged` |
| `POST` | `/api/tags/{id}/relationships/flows` | `tag_flows` | `tags apply` |
| `DELETE` | `/api/tags/{id}/relationships/flows` | `remove_tag_from_flows` | `tags remove` |
| `GET` | `/api/tags/{id}/relationships/lists` | `get_list_ids_for_tag` | `inline:tags tagged` |
| `POST` | `/api/tags/{id}/relationships/lists` | `tag_lists` | `tags apply` |
| `DELETE` | `/api/tags/{id}/relationships/lists` | `remove_tag_from_lists` | `tags remove` |
| `GET` | `/api/tags/{id}/relationships/segments` | `get_segment_ids_for_tag` | `inline:tags tagged` |
| `POST` | `/api/tags/{id}/relationships/segments` | `tag_segments` | `tags apply` |
| `DELETE` | `/api/tags/{id}/relationships/segments` | `remove_tag_from_segments` | `tags remove` |
| `GET` | `/api/tags/{id}/relationships/tag-group` | `get_tag_group_id_for_tag` | `inline:tags get` |
| `GET` | `/api/tags/{id}/tag-group` | `get_tag_group_for_tag` | `api` |

## `template-clone` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/template-clone` | `clone_template` | `templates clone` |

## `template-conversion-jobs` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/template-conversion-jobs` | `get_template_conversion_jobs` | `templates conversions` |
| `POST` | `/api/template-conversion-jobs` | `create_template_conversion_job` | `templates conversions create` |
| `GET` | `/api/template-conversion-jobs/{id}` | `get_template_conversion_job` | `templates conversions get` |

## `template-preview-send-jobs` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/template-preview-send-jobs` | `create_template_preview_send_job` | `templates send-test` |

## `template-render` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/template-render` | `render_template` | `templates render` |

## `template-universal-content` (5 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/template-universal-content` | `get_all_universal_content` | `templates universal list` |
| `POST` | `/api/template-universal-content` | `create_universal_content` | `templates universal create` |
| `GET` | `/api/template-universal-content/{id}` | `get_universal_content` | `templates universal get` |
| `PATCH` | `/api/template-universal-content/{id}` | `update_universal_content` | `templates universal update` |
| `DELETE` | `/api/template-universal-content/{id}` | `delete_universal_content` | `templates universal delete` |

## `template-universal-content-clone` (1 ops, 1 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/template-universal-content-clone` | `clone_universal_content` | `templates universal clone` |

## `templates` (5 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/templates` | `get_templates` | `templates list` |
| `POST` | `/api/templates` | `create_template` | `templates create` |
| `GET` | `/api/templates/{id}` | `get_template` | `templates get` |
| `PATCH` | `/api/templates/{id}` | `update_template` | `templates update` |
| `DELETE` | `/api/templates/{id}` | `delete_template` | `templates delete` |

## `text-messaging-configurations` (2 ops, 2 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/text-messaging-configurations` | `create_text_messaging_configuration` | `sms configurations create` |
| `GET` | `/api/text-messaging-configurations/{id}` | `get_text_messaging_configuration` | `sms configurations get` |

## `text-messaging-sender-registrations` (2 ops, 2 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `POST` | `/api/text-messaging-sender-registrations` | `create_text_messaging_sender_registration` | `sms registrations create` |
| `GET` | `/api/text-messaging-sender-registrations/{id}` | `get_text_messaging_sender_registration` | `sms registrations get` |

## `text-messaging-senders` (5 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/text-messaging-senders` | `get_text_messaging_senders` | `sms senders list` |
| `POST` | `/api/text-messaging-senders` | `create_text_messaging_sender` | `sms senders create` |
| `GET` | `/api/text-messaging-senders/{id}` | `get_text_messaging_sender` | `sms senders get` |
| `GET` | `/api/text-messaging-senders/{id}/relationships/text-messaging-sender-registration` | `get_messaging_sender_registration_id_for_text_messaging_sender` | `api` |
| `GET` | `/api/text-messaging-senders/{id}/text-messaging-sender-registration` | `get_messaging_sender_registration_for_text_messaging_sender` | `api` |

## `tracking-settings` (3 ops, 3 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/tracking-settings` | `get_tracking_settings` | `tracking list` |
| `GET` | `/api/tracking-settings/{id}` | `get_tracking_setting` | `tracking get` |
| `PATCH` | `/api/tracking-settings/{id}` | `update_tracking_setting` | `tracking update` |

## `translations` (13 ops, 2 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/translations` | `get_translations` | `templates translations` |
| `POST` | `/api/translations` | `create_translation` | `templates translations create` |
| `GET` | `/api/translations/{id}` | `get_translation` | `api` |
| `PATCH` | `/api/translations/{id}` | `update_translation` | `api` |
| `DELETE` | `/api/translations/{id}` | `delete_translation` | `api` |
| `GET` | `/api/translations/{id}/campaign-variation` | `get_campaign_variation_for_translation` | `api` |
| `GET` | `/api/translations/{id}/flow-message` | `get_flow_message_for_translation` | `api` |
| `GET` | `/api/translations/{id}/relationships/campaign-variation` | `get_campaign_variation_id_for_translation` | `api` |
| `GET` | `/api/translations/{id}/relationships/flow-message` | `get_flow_message_id_for_translation` | `api` |
| `GET` | `/api/translations/{id}/relationships/template` | `get_template_id_for_translation` | `api` |
| `GET` | `/api/translations/{id}/relationships/template-universal-content` | `get_template_universal_content_id_for_translation` | `api` |
| `GET` | `/api/translations/{id}/template` | `get_template_for_translation` | `api` |
| `GET` | `/api/translations/{id}/template-universal-content` | `get_template_universal_content_for_translation` | `api` |

## `web-feeds` (5 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/web-feeds` | `get_web_feeds` | `webfeeds list` |
| `POST` | `/api/web-feeds` | `create_web_feed` | `webfeeds create` |
| `GET` | `/api/web-feeds/{id}` | `get_web_feed` | `webfeeds get` |
| `PATCH` | `/api/web-feeds/{id}` | `update_web_feed` | `webfeeds update` |
| `DELETE` | `/api/web-feeds/{id}` | `delete_web_feed` | `webfeeds delete` |

## `webhook-topics` (2 ops, 2 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/webhook-topics` | `get_webhook_topics` | `webhooks topics` |
| `GET` | `/api/webhook-topics/{id}` | `get_webhook_topic` | `webhooks topic get` |

## `webhooks` (5 ops, 5 dedicated)

| Method | Path | Operation | Surface |
| --- | --- | --- | --- |
| `GET` | `/api/webhooks` | `get_webhooks` | `webhooks list` |
| `POST` | `/api/webhooks` | `create_webhook` | `webhooks create` |
| `GET` | `/api/webhooks/{id}` | `get_webhook` | `webhooks get` |
| `PATCH` | `/api/webhooks/{id}` | `update_webhook` | `webhooks update` |
| `DELETE` | `/api/webhooks/{id}` | `delete_webhook` | `webhooks delete` |

