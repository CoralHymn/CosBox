package cc.benng.cosbox

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import androidx.core.content.FileProvider
import java.io.File

/**
 * 进程启动时由系统自动实例化（见 AndroidManifest.xml 中的 provider 声明），
 * 保存 Application Context，并通过 JNI 为 Rust 侧提供 Android 安装能力。
 */
class CosBoxBridge : ContentProvider() {
  companion object {
    @Volatile
    private var appContext: Context? = null

    /** Rust 侧通过 JNI 按名称调用（保持方法名与 proguard-rules.pro 同步）。 */
    @JvmStatic
    fun getAppContext(): Context? = appContext

    /**
     * 把 APK 写入应用缓存并调起系统安装器。
     * 返回 installer_opened 或 permission_required。
     */
    @JvmStatic
    fun installApk(filename: String, bytesBase64: String): String {
      val context = appContext ?: error("应用上下文尚未初始化")
      val safeName = filename.map { ch ->
        if (ch.isControl() || ch in "\\/:*?\"<>|") '_' else ch
      }.joinToString("")
      val dir = File(context.cacheDir, "updates").apply { mkdirs() }
      val apk = File(dir, safeName)
      apk.outputStream().use { output ->
        output.write(Base64.decode(bytesBase64, Base64.DEFAULT))
      }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        !context.packageManager.canRequestPackageInstalls(context)
      ) {
        val settings = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${context.packageName}")
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(settings)
        return "permission_required"
      }
      val uri = FileProvider.getUriForFile(
        context,
        "${context.packageName}.fileprovider",
        apk
      )
      val install = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, "application/vnd.android.package-archive")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(install)
      return "installer_opened"
    }
  }

  override fun onCreate(): Boolean {
    appContext = context?.applicationContext
    return true
  }

  override fun query(
    uri: Uri,
    projection: Array<out String>?,
    selection: String?,
    selectionArgs: Array<out String>?,
    sortOrder: String?
  ): Cursor? = null

  override fun getType(uri: Uri): String? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

  override fun update(
    uri: Uri,
    values: ContentValues?,
    selection: String?,
    selectionArgs: Array<out String>?
  ): Int = 0
}
