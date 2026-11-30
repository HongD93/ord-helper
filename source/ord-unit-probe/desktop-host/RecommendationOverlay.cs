using System.Diagnostics;
using System.Runtime.InteropServices;

namespace OrdDesktopHost;

internal sealed class RecommendationOverlay : Form
{
    private const int ToggleHotkey = 1;
    private const uint ToggleModifiers = 0x0002 | 0x0004 | 0x4000; // Ctrl, Shift, no repeat
    private const int WmHotkey = 0x0312;
    private const double GoldIconShare = 0.582;
    private const int OverlayWidth = 460;
    private readonly System.Windows.Forms.Timer timer = new() { Interval = 150 };
    private readonly Font titleFont = new("Malgun Gothic", 13, FontStyle.Bold);
    private readonly Font bodyFont = new("Malgun Gothic", 9);
    private string title = "";
    private string detail = "";
    private string shortcut = "";
    private Rectangle titleBounds, detailBounds, progressBounds, actionBounds, rareBounds, shortcutBounds;
    private int layoutHeight;
    private string layoutKey = "";
    private double? percent;
    private string? action;
    private string? actionId;
    private string? rareAction;
    private string? rareActionId;
    private string? lastClickedActionId;
    private DateTimeOffset actionClickedAt;
    private (string Action, string Id, int ProcessId)? pressedAction;
    private int processId;
    private DateTimeOffset observedAt;
    private IntPtr trackedWindow;
    private bool hotkeyRegistered;
    private bool displayEnabled = true;
    public event Action<string, string, int>? ActionRequested;

    public RecommendationOverlay()
    {
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        TopMost = true;
        Opacity = 0.94;
        BackColor = Color.FromArgb(25, 31, 47);
        Text = "원랜디 추천";
        DoubleBuffered = true;
        timer.Tick += (_, _) => RefreshPosition();
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            const int wsExToolWindow = 0x00000080;
            const int wsExNoActivate = 0x08000000;
            var parameters = base.CreateParams;
            parameters.ExStyle |= wsExToolWindow | wsExNoActivate;
            return parameters;
        }
    }

    public void UpdateRecommendation(int pid, DateTimeOffset timestamp, string heading, string explanation,
        double? progress, string? nextAction, string? nextActionId, string? nextRareAction, string? nextRareActionId)
    {
        if (!Fresh(timestamp) || pid <= 0 || heading.Length is < 1 or > 120 || explanation.Length > 160 ||
            heading.Any(char.IsControl) || explanation.Any(char.IsControl) ||
            progress is not null && (!double.IsFinite(progress.Value) || progress < 0 || progress > 100) ||
            nextAction is not null && nextAction is not ("craft" or "stop") ||
            nextAction is not null && !ValidId(nextActionId) ||
            nextRareAction is not null && nextRareAction is not ("craft" or "wait") ||
            nextRareAction == "craft" && !ValidId(nextRareActionId))
        {
            Clear();
            return;
        }
        if (pid == processId && timestamp < observedAt) return;
        if (pid != processId) trackedWindow = IntPtr.Zero;
        processId = pid;
        observedAt = timestamp;
        title = heading;
        detail = explanation;
        percent = progress;
        action = nextAction;
        actionId = nextAction is null ? null : nextActionId;
        rareAction = nextRareAction;
        rareActionId = nextRareAction == "craft" ? nextRareActionId : null;
        Invalidate();
        timer.Start();
        RefreshPosition();
    }

    private static bool ValidId(string? id) => id is { Length: >= 1 and <= 64 } && !id.Any(char.IsControl);

    public void Clear()
    {
        processId = 0;
        observedAt = default;
        action = actionId = rareAction = rareActionId = lastClickedActionId = null;
        timer.Stop();
        StopTrackingWindow();
    }

    private void RefreshPosition()
    {
        if (!Fresh(observedAt))
        {
            Clear();
            return;
        }
        UpdateLayout();
        var window = GetForegroundWindow();
        GetWindowThreadProcessId(window, out var windowPid);
        if (window == IntPtr.Zero || windowPid != processId || IsIconic(window) ||
            !GetClientRect(window, out var client) || !GetGameBounds(window, client, layoutHeight, out var bounds))
        {
            StopTrackingWindow();
            return;
        }
        if (window != trackedWindow)
        {
            StopTrackingWindow();
            if (!IsMatchingGameWindow(window)) return;
            trackedWindow = window;
        }
        if (!hotkeyRegistered)
        {
            hotkeyRegistered = RegisterHotKey(Handle, ToggleHotkey, ToggleModifiers, (uint)Keys.F10);
            shortcut = hotkeyRegistered ? "Ctrl+Shift+F10 · 표시 전환" : "";
            Invalidate();
        }
        if (!displayEnabled) return;
        if (Bounds != bounds) Bounds = bounds;
        if (!Visible) Show();
    }

    private bool IsMatchingGameWindow(IntPtr window)
    {
        try
        {
            using var game = Process.GetProcessById(processId);
            return HelperWindow.GameProcessName(game.ProcessName) && game.MainWindowHandle == window &&
                game.StartTime.ToUniversalTime() <= observedAt.UtcDateTime;
        }
        catch (Exception error) when (error is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            return false;
        }
    }

    // 제목과 설명은 길면 두 줄까지 보이고 카드 높이를 그만큼 늘린다.
    private void UpdateLayout()
    {
        var key = DeviceDpi + "\n" + title + "\n" + detail + "\n" + (rareAction is not null);
        if (key == layoutKey) return;
        layoutKey = key;
        using var graphics = CreateGraphics();
        var gap = Scaled(0, 0, 0, 1).Height;
        var content = Scaled(12, 6, OverlayWidth - 24, 0);
        titleBounds = new Rectangle(content.X, content.Y, content.Width, TextHeight(graphics, title, titleFont, content.Width));
        detailBounds = new Rectangle(content.X, titleBounds.Bottom + 3 * gap, content.Width, TextHeight(graphics, detail, bodyFont, content.Width));
        var row = Scaled(12, 0, OverlayWidth - 24, 31);
        var button = Scaled(OverlayWidth - 12 - 116, 0, 116, 31);
        var top = detailBounds.Bottom + 8 * gap;
        // 조합(희귀 단위)은 자동 조합(한 번에) 왼쪽에 둔다.
        var rare = Scaled(OverlayWidth - 12 - 116 - 8 - 84, 0, 84, 31);
        actionBounds = new Rectangle(button.X, top, button.Width, button.Height);
        rareBounds = rareAction is null ? Rectangle.Empty : new Rectangle(rare.X, top, rare.Width, rare.Height);
        progressBounds = new Rectangle(row.X, top, (rareAction is null ? button.X : rare.X) - row.X - 8 * gap, row.Height);
        shortcutBounds = new Rectangle(row.X, top + row.Height + 2 * gap, row.Width, Scaled(0, 0, 0, 22).Height);
        layoutHeight = shortcutBounds.Bottom + 4 * gap;
        Invalidate();
    }

    private static int TextHeight(Graphics graphics, string text, Font font, int width)
    {
        var line = TextRenderer.MeasureText(graphics, "가", font, Size.Empty, TextFormatFlags.NoPrefix).Height;
        var wrapped = TextRenderer.MeasureText(graphics, text, font, new Size(width, int.MaxValue), TextFormatFlags.NoPrefix | TextFormatFlags.WordBreak).Height;
        return Math.Clamp(wrapped, line, 2 * line);
    }

    private static bool GetGameBounds(IntPtr window, NativeRect client, int height, out Rectangle bounds)
    {
        bounds = Rectangle.Empty;
        var origin = new Point();
        if (!ClientToScreen(window, ref origin)) return false;
        var full = new Rectangle(origin.X, origin.Y, client.Right, client.Bottom);
        var game = Rectangle.Intersect(full, Screen.FromHandle(window).WorkingArea);
        var scale = Math.Max(96u, GetDpiForWindow(window)) / 96d;
        var width = (int)(OverlayWidth * scale);
        var inset = (int)(16 * scale);
        if (game.Width < width + 2 * inset || game.Height < height + 4 * inset) return false;
        // 오른쪽 위는 맵의 라운드 표시를 가리므로 화면 위 자원 표시줄의 금 아이콘 아래에 둔다.
        // 1.28은 4:3 화면을 창 너비에 맞춰 늘리므로 금 아이콘은 창 너비의 약 58% 지점이다(2560 너비에서 약 1490).
        var left = Math.Clamp(full.Left + (int)(full.Width * GoldIconShare), game.Left + inset, game.Right - width - inset);
        bounds = new Rectangle(left, game.Top + 3 * inset, width, height);
        return true;
    }

    private void StopTrackingWindow()
    {
        pressedAction = null;
        if (IsHandleCreated && Capture) Capture = false;
        trackedWindow = IntPtr.Zero;
        if (hotkeyRegistered)
        {
            UnregisterHotKey(Handle, ToggleHotkey);
            hotkeyRegistered = false;
        }
        if (Visible) Hide();
    }

    protected override void WndProc(ref Message message)
    {
        const int wmNcHitTest = 0x0084;
        const int wmMouseActivate = 0x0021;
        if (message.Msg == wmMouseActivate)
        {
            message.Result = (IntPtr)3; // MA_NOACTIVATE
            return;
        }
        if (message.Msg == wmNcHitTest)
        {
            var coordinates = unchecked((long)message.LParam);
            var point = PointToClient(new Point((short)(coordinates & 0xffff), (short)((coordinates >> 16) & 0xffff)));
            message.Result = (IntPtr)(actionBounds.Contains(point) || rareBounds.Contains(point) ? 1 : -1); // HTCLIENT / HTTRANSPARENT
            return;
        }
        if (message.Msg == WmHotkey && message.WParam == ToggleHotkey)
        {
            if (!hotkeyRegistered || GetForegroundWindow() != trackedWindow) return;
            displayEnabled = !displayEnabled;
            if (displayEnabled) RefreshPosition();
            else Hide();
            return;
        }
        base.WndProc(ref message);
    }

    public bool IsGameForeground(int pid) => pid == processId && trackedWindow != IntPtr.Zero &&
        Fresh(observedAt) && GetForegroundWindow() == trackedWindow && WindowProcess(trackedWindow) == processId;

    private static uint WindowProcess(IntPtr window)
    {
        GetWindowThreadProcessId(window, out var pid);
        return pid;
    }

    private Rectangle Scaled(int x, int y, int width, int height)
    {
        var scale = Math.Max(96, DeviceDpi) / 96f;
        return new Rectangle((int)(x * scale), (int)(y * scale), (int)(width * scale), (int)(height * scale));
    }

    // 한 번 누르면 3초 동안 두 버튼을 모두 잠가 겹쳐 눌리지 않게 한다.
    private bool CanPress(string? id) => id is not null && IsGameForeground(processId) &&
        (lastClickedActionId is null || lastClickedActionId != actionId && lastClickedActionId != rareActionId ||
            DateTimeOffset.UtcNow - actionClickedAt > TimeSpan.FromSeconds(3));
    private bool ActionEnabled => action is not null && CanPress(actionId);
    private bool RareEnabled => rareAction == "craft" && CanPress(rareActionId);
    private (string Action, string Id, int ProcessId)? ActionAt(Point point) =>
        actionBounds.Contains(point) && ActionEnabled ? (action!, actionId!, processId) :
        rareBounds.Contains(point) && RareEnabled ? (rareAction!, rareActionId!, processId) : null;

    protected override void OnPaint(PaintEventArgs args)
    {
        base.OnPaint(args);
        const TextFormatFlags flags = TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix;
        const TextFormatFlags wrapped = TextFormatFlags.EndEllipsis | TextFormatFlags.WordBreak | TextFormatFlags.TextBoxControl | TextFormatFlags.NoPrefix;
        TextRenderer.DrawText(args.Graphics, title, titleFont, titleBounds, Color.White, wrapped);
        TextRenderer.DrawText(args.Graphics, detail, bodyFont, detailBounds, Color.FromArgb(220, 225, 241), wrapped);
        TextRenderer.DrawText(args.Graphics, percent.HasValue ? "재료 " + Math.Round(percent.Value) + "%" : "",
            bodyFont, progressBounds, Color.White, flags);
        DrawButton(args.Graphics, actionBounds, action == "stop" ? "조합 중지" : "자동 조합", ActionEnabled, flags);
        if (rareAction is not null) DrawButton(args.Graphics, rareBounds, "조합", RareEnabled, flags);
        TextRenderer.DrawText(args.Graphics, shortcut, bodyFont, shortcutBounds, Color.FromArgb(187, 199, 225), flags);
    }

    private void DrawButton(Graphics graphics, Rectangle bounds, string text, bool enabled, TextFormatFlags flags)
    {
        using var background = new SolidBrush(enabled ? Color.FromArgb(65, 105, 175) : Color.FromArgb(53, 61, 77));
        graphics.FillRectangle(background, bounds);
        TextRenderer.DrawText(graphics, text, bodyFont, bounds, enabled ? Color.White : Color.FromArgb(157, 165, 181),
            flags | TextFormatFlags.HorizontalCenter);
    }

    protected override void OnMouseDown(MouseEventArgs args)
    {
        base.OnMouseDown(args);
        if (args.Button != MouseButtons.Left || ActionAt(args.Location) is not { } target) return;
        pressedAction = target;
        Capture = true;
    }

    protected override void OnMouseUp(MouseEventArgs args)
    {
        base.OnMouseUp(args);
        var pressed = pressedAction;
        pressedAction = null;
        if (Capture) Capture = false;
        if (args.Button != MouseButtons.Left || pressed is null || ActionAt(args.Location) != pressed) return;
        var (requestedAction, requestedId, _) = pressed.Value;
        lastClickedActionId = requestedId;
        actionClickedAt = DateTimeOffset.UtcNow;
        Invalidate();
        ActionRequested?.Invoke(requestedAction, requestedId, processId);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && !IsDisposed)
        {
            Clear();
            timer.Dispose();
            base.Dispose(disposing);
            titleFont.Dispose();
            bodyFont.Dispose();
            return;
        }
        base.Dispose(disposing);
    }

    private static bool Fresh(DateTimeOffset timestamp) =>
        DateTimeOffset.UtcNow - timestamp is { TotalSeconds: >= -1 and <= 3 };

    [StructLayout(LayoutKind.Sequential)]
    private struct NativeRect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr window, out NativeRect rect);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32.dll")] private static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr window, int id);
}
