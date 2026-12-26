package com.spendi.capture

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.widget.RemoteViews
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SpendiWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    val summary = context.getSharedPreferences("spendi_widget", Context.MODE_PRIVATE)
      .getString("summary", "Open Spendi")
    val views = RemoteViews(context.packageName, R.layout.spendi_widget)
    views.setTextViewText(R.id.spendi_summary, summary)
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      views.setOnClickPendingIntent(R.id.spendi_root, PendingIntent.getActivity(context, 0, it,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    manager.updateAppWidget(ids, views)
  }
}

class SpendiWidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SpendiWidget")
    Function("publish") { text: String ->
      val context = appContext.reactContext ?: return@Function
      context.getSharedPreferences("spendi_widget", Context.MODE_PRIVATE).edit().putString("summary", text).apply()
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, SpendiWidget::class.java))
      if (ids.isNotEmpty()) SpendiWidget().onUpdate(context, manager, ids)
    }
  }
}
