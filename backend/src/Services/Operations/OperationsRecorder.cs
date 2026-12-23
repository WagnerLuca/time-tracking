namespace TimeTracking.Api.Services;

/// <summary>
/// Collects response times and usage in memory; <see cref="OperationsFlushService"/> writes them once a minute.
/// A request only takes the lock for a few additions and never touches the database.
/// </summary>
public sealed class OperationsRecorder
{
    public sealed class Metric
    {
        public int Requests, ClientErrors, ServerErrors;
        public double TotalMs, MaxMs;
        public long SqlCommands;
        public readonly int[] Buckets = new int[DurationHistogram.BucketCount];

        public void Add(Metric other)
        {
            Requests += other.Requests;
            ClientErrors += other.ClientErrors;
            ServerErrors += other.ServerErrors;
            TotalMs += other.TotalMs;
            MaxMs = Math.Max(MaxMs, other.MaxMs);
            SqlCommands += other.SqlCommands;
            for (var i = 0; i < Buckets.Length; i++) Buckets[i] += other.Buckets[i];
        }
    }

    /// <summary>What was collected since the last flush. <c>Slot</c> = the UTC quarter hour, enough to find any time zone's day.</summary>
    public sealed class Batch
    {
        public readonly Dictionary<(DateTime Hour, string Method, string Route), Metric> Metrics = [];
        public readonly HashSet<(string Slug, int UserId, DateTime Slot)> Active = [];
        public readonly Dictionary<(string Slug, DateTime Slot), int> Exports = [];

        public bool IsEmpty => Metrics.Count == 0 && Active.Count == 0 && Exports.Count == 0;
    }

    private readonly Lock _lock = new();
    private Batch _batch = new();

    public void Request(string method, string route, int status, double ms, int sqlCommands, DateTime nowUtc)
    {
        var one = new Metric
        {
            Requests = 1,
            ClientErrors = status is >= 400 and < 500 ? 1 : 0,
            ServerErrors = status >= 500 ? 1 : 0,
            TotalMs = ms,
            MaxMs = ms,
            SqlCommands = sqlCommands
        };
        one.Buckets[DurationHistogram.IndexOf(ms)] = 1;
        lock (_lock) Add(_batch.Metrics, (Truncate(nowUtc, 60), method, route), one);
    }

    public void ActiveMember(string slug, int userId, DateTime nowUtc)
    {
        lock (_lock) _batch.Active.Add((slug, userId, Truncate(nowUtc, 15)));
    }

    public void Export(string slug, DateTime nowUtc)
    {
        var key = (slug, Truncate(nowUtc, 15));
        lock (_lock) _batch.Exports[key] = _batch.Exports.GetValueOrDefault(key) + 1;
    }

    /// <summary>Takes everything collected so far.</summary>
    public Batch Drain()
    {
        lock (_lock)
        {
            var batch = _batch;
            _batch = new Batch();
            return batch;
        }
    }

    /// <summary>Puts a batch back that could not be written, so the next flush tries again.</summary>
    public void Restore(Batch batch)
    {
        lock (_lock)
        {
            foreach (var (key, metric) in batch.Metrics) Add(_batch.Metrics, key, metric);
            _batch.Active.UnionWith(batch.Active);
            foreach (var (key, count) in batch.Exports) _batch.Exports[key] = _batch.Exports.GetValueOrDefault(key) + count;
        }
    }

    private static void Add<TKey>(Dictionary<TKey, Metric> to, TKey key, Metric metric) where TKey : notnull
    {
        if (to.TryGetValue(key, out var known)) known.Add(metric);
        else to[key] = metric;
    }

    private static DateTime Truncate(DateTime utc, int minutes) =>
        new(utc.Ticks - utc.Ticks % TimeSpan.FromMinutes(minutes).Ticks, DateTimeKind.Utc);
}
