# Monitoring and analytics

[OpenRec Console](../README.md)

**监控大盘** queries the Grafana datasource with UID `prometheus` through the existing
console proxy. The five-minute summary refreshes every 30 seconds. The target
counts represent successful Prometheus scrapes. The time selector controls the
embedded dashboard and external link independently of the summary.

See [how to read the dashboard](https://github.com/open-rec/openrec/blob/master/deploy/platform/README.md#reading-the-online-dashboard) for API errors, model status and JVM heap usage.

## Business metrics

**数据分析** uses UTC dates. The scope above the results shows the query that
produced them. Use the traffic and purchase views or export daily counts and
ratios as CSV. Missing denominators appear as a dash in the page and a blank
CSV field. The export uses the returned daily rows without another Spark job.

The Data Analysis module submits a four-core Spark aggregation over the selected Hive event
partitions and caches identical queries for five minutes. It reports PV/UV CTR, PV/UV CVR, active
items, GMV, their underlying counts, and a daily trend. GMV requires `buy.extFields.quantity` and
`buy.extFields.price`; malformed or missing values contribute zero and are excluded from the
displayed valid-GMV-order count. Date ranges are limited to 366 days.
