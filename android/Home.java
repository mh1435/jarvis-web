package com.mh1435.yume;

import android.app.*;
import android.content.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.provider.AlarmClock;
import android.text.format.DateFormat;
import android.view.*;
import android.widget.*;
import java.util.Calendar;

public final class Home extends Activity {
    private static final String SITE = "https://anime-ai-v2.onrender.com/";
    private LinearLayout stack;

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void label(String title, int size) {
        TextView text = new TextView(this);
        text.setText(title);
        text.setTextSize(size);
        text.setTextColor(size > 20 ? 0xfffafafa : 0xffb8b8c5);
        text.setPadding(0, dp(18), 0, dp(6));
        stack.addView(text);
    }

    private void action(String title, boolean primary, View.OnClickListener listener) {
        Button button = new Button(this);
        button.setText(title);
        button.setAllCaps(false);
        button.setTextSize(16);
        button.setTextColor(primary ? 0xff171721 : 0xffffffff);
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(18));
        shape.setColor(primary ? 0xffd5ceff : 0xff25252d);
        button.setBackground(new android.graphics.drawable.RippleDrawable(
            android.content.res.ColorStateList.valueOf(0x33777799), shape, null));
        button.setOnClickListener(listener);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, dp(54));
        params.topMargin = dp(10);
        stack.addView(button, params);
    }

    private void launch(Intent intent) {
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException | SecurityException error) {
            Toast.makeText(this, Intent.ACTION_VIEW.equals(intent.getAction())
                ? "Install a browser to open Yume." : "A compatible Clock app is required.", Toast.LENGTH_LONG).show();
        }
    }

    private void web(String fragment) {
        Intent tab = new Intent(Intent.ACTION_VIEW, Uri.parse(SITE + fragment));
        Bundle options = new Bundle();
        options.putBinder("android.support.customtabs.extra.SESSION", null);
        tab.putExtras(options);
        tab.putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", 0xff17171b);
        launch(tab);
    }

    private void pickAlarm() {
        Calendar time = Calendar.getInstance();
        time.add(Calendar.HOUR_OF_DAY, 1);
        new TimePickerDialog(this, (picker, hour, minute) ->
            launch(new Intent(AlarmClock.ACTION_SET_ALARM)
                .putExtra(AlarmClock.EXTRA_HOUR, hour)
                .putExtra(AlarmClock.EXTRA_MINUTES, minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, "Yume")),
            time.get(Calendar.HOUR_OF_DAY), time.get(Calendar.MINUTE),
            DateFormat.is24HourFormat(this)).show();
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(0xff141418);
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        stack = new LinearLayout(this);
        stack.setOrientation(LinearLayout.VERTICAL);
        stack.setPadding(dp(24), dp(28), dp(24), dp(24));
        scroll.addView(stack);
        ImageView icon = new ImageView(this);
        icon.setImageDrawable(getApplicationInfo().loadIcon(getPackageManager()));
        stack.addView(icon, dp(64), dp(64));
        label("Yume AI", 32);
        action("Open chat", true, v -> web(""));
        action("My tasks", false, v -> web("#tasks"));
        action("Voice reminders", false, v -> web("#reminders"));
        action("Routines", false, v -> web("#routines"));
        label("Phone Clock", 21);
        action("Set an alarm", false, v -> pickAlarm());
        action("Focus timer", false, v -> {
            final int[] minutes = {5, 15, 25, 50};
            new AlertDialog.Builder(this).setTitle("Focus duration")
                .setItems(new String[]{"5 minutes","15 minutes","25 minutes","50 minutes"},
                    (dialog, index) -> launch(new Intent(AlarmClock.ACTION_SET_TIMER)
                        .putExtra(AlarmClock.EXTRA_LENGTH, minutes[index] * 60)
                        .putExtra(AlarmClock.EXTRA_MESSAGE, "Yume focus"))).show();
        });
        label("Phone alarms use your Clock sound. For character voices, keep Voice reminders open.", 14);
        setContentView(scroll);
    }
}
