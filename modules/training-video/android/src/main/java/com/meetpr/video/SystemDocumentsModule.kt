package com.meetpr.video

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// Let Android choose the handler. Never ask PackageManager which apps are installed.
class SystemDocumentsModule : Module() {
  private lateinit var createCsv: AppContextActivityResultLauncher<String, Uri?>

  override fun definition() = ModuleDefinition {
    Name("SystemDocuments")

    AsyncFunction("openFiling") {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://beian.miit.gov.cn/"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        requireNotNull(appContext.reactContext).startActivity(intent)
        true
      } catch (_: ActivityNotFoundException) {
        false
      }
    }

    RegisterActivityContracts {
      createCsv = registerForActivityResult(CreateCsv())
    }

    AsyncFunction("saveCsv") Coroutine { source: String ->
      val context = requireNotNull(appContext.reactContext)
      val uri = Uri.parse(source)
      require(uri.scheme == "file" && uri.authority.isNullOrEmpty())
      val file = File(requireNotNull(uri.path)).canonicalFile
      require(file.parentFile == context.cacheDir.canonicalFile && file.name.matches(Regex("meetpr-training-log-[0-9]{8}\\.csv")))
      val destination = withContext(Dispatchers.Main) { createCsv.launch(file.name) }
      if (destination != null) {
        require(destination.scheme == "content")
        withContext(Dispatchers.IO) {
          val resolver = context.contentResolver
          writeCsvDocument({ file.inputStream() }, { resolver.openOutputStream(destination) }) {
            if (!runCatching { DocumentsContract.deleteDocument(resolver, destination) }.getOrDefault(false)) {
              check(resolver.delete(destination, null, null) > 0)
            }
          }
        }
      }
      destination != null
    }
  }

  private class CreateCsv : AppContextActivityResultContract<String, Uri?> {
    override fun createIntent(context: Context, input: String) = Intent(Intent.ACTION_CREATE_DOCUMENT)
      .addCategory(Intent.CATEGORY_OPENABLE)
      .setType("text/csv")
      .putExtra(Intent.EXTRA_TITLE, input)

    override fun parseResult(input: String, resultCode: Int, intent: Intent?): Uri? =
      if (resultCode == Activity.RESULT_OK) intent?.data ?: Uri.EMPTY else null
  }
}

internal fun writeCsvDocument(source: () -> InputStream, destination: () -> OutputStream?, delete: () -> Unit) {
  try {
    source().use { input ->
      requireNotNull(destination()).use { output ->
        check(input.copyTo(output) > 0)
      }
    }
  } catch (failure: Throwable) {
    // ACTION_CREATE_DOCUMENT has already created a new file. Never leave a
    // partial export if the provider can remove it, including on close failure.
    runCatching(delete).exceptionOrNull()?.let { failure.addSuppressed(it) }
    throw failure
  }
}
