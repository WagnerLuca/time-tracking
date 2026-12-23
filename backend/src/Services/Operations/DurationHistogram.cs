namespace TimeTracking.Api.Services;

/// <summary>
/// Fixed duration classes, so hours, restarts and endpoints can simply be added up and still give percentiles
/// (accurate to the width of a class). Changing the bounds makes stored rows meaningless: delete them then.
/// </summary>
public static class DurationHistogram
{
    /// <summary>Upper bound of each class in ms; the last class is open-ended.</summary>
    public static readonly double[] UpperBoundsMs = [5, 10, 20, 35, 50, 75, 100, 150, 250, 500, 1000, 2500, 5000];

    public static int BucketCount => UpperBoundsMs.Length + 1;

    public static int IndexOf(double ms)
    {
        var i = 0;
        while (i < UpperBoundsMs.Length && ms > UpperBoundsMs[i]) i++;
        return i;
    }

    /// <summary>The <paramref name="p"/> quantile (0..1), interpolated inside its class and never above the slowest request; null without requests.</summary>
    public static double? Percentile(IReadOnlyList<long> buckets, double p, double maxMs)
    {
        var total = buckets.Sum();
        if (total == 0) return null;
        var rank = p * total;
        long below = 0;
        for (var i = 0; i < buckets.Count; i++)
        {
            if (buckets[i] == 0) continue;
            if (below + buckets[i] >= rank)
            {
                var lower = i == 0 ? 0 : UpperBoundsMs[i - 1];
                var upper = i < UpperBoundsMs.Length ? Math.Min(UpperBoundsMs[i], maxMs) : maxMs;
                return Math.Min(maxMs, lower + Math.Max(0, upper - lower) * ((rank - below) / buckets[i]));
            }
            below += buckets[i];
        }
        return maxMs;
    }
}
