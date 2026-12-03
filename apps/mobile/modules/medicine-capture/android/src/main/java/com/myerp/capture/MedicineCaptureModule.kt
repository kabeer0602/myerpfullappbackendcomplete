package com.myerp.capture

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.speech.RecognizerIntent
import android.util.Base64
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.FileProvider
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.math.max

class MedicinePhotoProvider : FileProvider()

class MedicineCaptureModule : Module() {
  private val photoRequest = 27310
  private val speechRequest = 27311
  private val barcodeRequest = 27312
  private var pending: Promise? = null
  private var cameraFile: File? = null
  private var cameraUri: Uri? = null

  override fun definition() = ModuleDefinition {
    Name("MedicineCapture")

    AsyncFunction("photo") { useCamera: Boolean, promise: Promise ->
      launch(photoRequest, promise) { activity ->
        if (useCamera) cameraIntent(activity)
        else Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
      }
    }

    AsyncFunction("barcode") { promise: Promise ->
      launch(barcodeRequest, promise, ::cameraIntent)
    }

    AsyncFunction("printReceipt") { label: String, html: String, paper: String, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("ERR_PRINT", "Open My ERP before printing.", null)
      } else {
        activity.runOnUiThread {
          val web = WebView(activity)
          web.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String?) {
              try {
                val printer = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
                val attributes = PrintAttributes.Builder().setColorMode(PrintAttributes.COLOR_MODE_MONOCHROME)
                val media = when (paper) {
                  "58 mm" -> PrintAttributes.MediaSize("receipt_58", "58 mm receipt", 2283, 11000)
                  "80 mm" -> PrintAttributes.MediaSize("receipt_80", "80 mm receipt", 3150, 11000)
                  else -> PrintAttributes.MediaSize.ISO_A4
                }
                printer.print(label, view.createPrintDocumentAdapter(label), attributes.setMediaSize(media).build())
                promise.resolve(null)
              } catch (error: Exception) {
                promise.reject("ERR_PRINT", "The print service is unavailable.", error)
              }
            }
          }
          web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
        }
      }
    }

    AsyncFunction("speak") { language: String, promise: Promise ->
      launch(speechRequest, promise) {
        Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
          .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
          .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 4)
      }
    }

    OnActivityResult { activity, result ->
      if (result.requestCode == photoRequest || result.requestCode == speechRequest || result.requestCode == barcodeRequest) {
        val promise = pending
        if (result.resultCode != Activity.RESULT_OK) {
          finish()
          promise?.resolve(null)
        } else if (result.requestCode == speechRequest) {
          val words = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
          finish()
          promise?.resolve(words?.take(4))
        } else if (promise != null) {
          readPhoto(activity.applicationContext, result.data?.data ?: cameraUri, promise, result.requestCode == barcodeRequest)
        }
      }
    }
  }

  private fun cameraIntent(activity: Activity): Intent {
    val directory = File(activity.cacheDir, "medicine-photos").apply { mkdirs() }
    val file = File.createTempFile("capture-", ".jpg", directory)
    cameraFile = file
    val uri = FileProvider.getUriForFile(activity, activity.packageName + ".medicine-photos", file)
    cameraUri = uri
    return Intent(MediaStore.ACTION_IMAGE_CAPTURE)
      .putExtra(MediaStore.EXTRA_OUTPUT, uri)
      .apply {
        clipData = ClipData.newRawUri("Medicine pack", uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
      }
  }

  private fun launch(code: Int, promise: Promise, intent: (Activity) -> Intent) {
    val activity = appContext.currentActivity
    if (activity == null) {
      promise.reject("ERR_CAPTURE", "Open My ERP before capturing a product.", null)
      return
    }
    activity.runOnUiThread {
      if (pending != null) {
        promise.reject("ERR_CAPTURE_BUSY", "Finish the current capture first.", null)
        return@runOnUiThread
      }
      pending = promise
      try {
        @Suppress("DEPRECATION")
        activity.startActivityForResult(intent(activity), code)
      } catch (error: Exception) {
        finish()
        promise.reject("ERR_CAPTURE_UNAVAILABLE", "Camera, photo picker or voice service is unavailable on this device.", error)
      }
    }
  }

  private fun finish() {
    pending = null
    cameraFile?.delete()
    cameraFile = null
    cameraUri = null
  }

  private fun readPhoto(context: Context, uri: Uri?, promise: Promise, scanBarcode: Boolean) {
    if (uri == null) {
      finish()
      promise.reject("ERR_PHOTO", "No image was returned. Try selecting a photo.", null)
      return
    }
    Thread {
      try {
        val bitmap = decode(context, uri, 1600)
        val image = InputImage.fromBitmap(bitmap, 0)
        if (scanBarcode) {
          val scanner = BarcodeScanning.getClient()
          scanner.process(image).addOnCompleteListener { task ->
            scanner.close()
            finish()
            if (!task.isSuccessful) promise.reject("ERR_BARCODE", "The barcode could not be read.", task.exception)
            else {
              val code = task.result.mapNotNull { it.rawValue }.firstOrNull { it.matches(Regex("[0-9]{8,14}")) }
              if (code == null) promise.reject("ERR_BARCODE", "No supported medicine barcode was found.", null)
              else promise.resolve(code)
            }
          }
          return@Thread
        }
        val photo = thumbnail(bitmap)
        val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        reader.process(image).addOnCompleteListener { task ->
          reader.close()
          finish()
          if (task.isSuccessful) {
            val lines = task.result.textBlocks.flatMap { block -> block.lines.map { it.text } }.take(20)
            promise.resolve(mapOf("lines" to lines, "photo" to photo))
          } else {
            promise.resolve(mapOf("lines" to emptyList<String>(), "photo" to photo))
          }
        }
      } catch (error: Exception) {
        appContext.currentActivity?.runOnUiThread { finish() } ?: finish()
        promise.reject("ERR_PHOTO", "This photo could not be read. Try another image.", error)
      }
    }.start()
  }

  private fun decode(context: Context, uri: Uri, maxSide: Int): Bitmap {
    if (Build.VERSION.SDK_INT >= 28) {
      return ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        val scale = minOf(1.0, maxSide.toDouble() / max(info.size.width, info.size.height))
        decoder.setTargetSize(max(1, (info.size.width * scale).toInt()), max(1, (info.size.height * scale).toInt()))
      }
    }
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    context.contentResolver.openInputStream(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    require(bounds.outWidth > 0 && bounds.outHeight > 0)
    val options = BitmapFactory.Options().apply {
      inSampleSize = 1
      while (max(bounds.outWidth, bounds.outHeight) / inSampleSize > maxSide * 2) inSampleSize *= 2
    }
    return context.contentResolver.openInputStream(uri).use { BitmapFactory.decodeStream(it, null, options) }
      ?: throw IllegalArgumentException("Unreadable image")
  }

  private fun thumbnail(source: Bitmap): String? {
    val scale = minOf(1.0, 380.0 / max(source.width, source.height))
    val bitmap = Bitmap.createScaledBitmap(source, max(1, (source.width * scale).toInt()), max(1, (source.height * scale).toInt()), true)
    for (quality in listOf(76, 54, 33)) {
      val buffer = ByteArrayOutputStream()
      bitmap.compress(Bitmap.CompressFormat.JPEG, quality, buffer)
      if (buffer.size() <= 100_000) {
        return "data:image/jpeg;base64," + Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP)
      }
    }
    return null
  }
}
