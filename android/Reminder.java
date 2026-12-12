package com.mh1435.yume;

import android.app.*;
import android.content.*;

public final class Reminder extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        if (!notifications.areNotificationsEnabled()) return;
        notifications.createNotificationChannel(new NotificationChannel("reminders", "Reminders", NotificationManager.IMPORTANCE_HIGH));
        PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, Home.class), PendingIntent.FLAG_IMMUTABLE);
        String text = intent.getStringExtra("text");
        notifications.notify(intent.getIntExtra("id",0), new Notification.Builder(context,"reminders")
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentTitle("Yume reminder")
            .setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text))
            .setAutoCancel(true).setContentIntent(open).build());
    }
}
