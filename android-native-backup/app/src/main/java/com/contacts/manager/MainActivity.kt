@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)

package com.contacts.manager

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.contacts.manager.data.YemenData
import com.contacts.manager.data.local.ChangeRequestEntity
import com.contacts.manager.data.local.ContactEntity
import com.contacts.manager.data.local.CustomFieldItem
import com.contacts.manager.data.local.CustomFieldsHelper
import com.contacts.manager.data.local.DistrictEntity
import com.contacts.manager.data.local.GeoLocationEntity
import com.contacts.manager.export.ExportFormat
import com.contacts.manager.export.VcfShareAndExport
import com.contacts.manager.ui.ContactsViewModel
import com.contacts.manager.ui.DirectoryUiState
import com.contacts.manager.ui.SortOrder
import com.contacts.manager.ui.icons.AppIcons
import com.contacts.manager.ui.theme.AppThemeId
import com.contacts.manager.update.AppUpdateConfig
import com.contacts.manager.update.InstallLaunchResult
import com.contacts.manager.update.UpdateEvaluation
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.ApiException
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.auth.UserProfileChangeRequest
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : ComponentActivity() {
    private val viewModel: ContactsViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                val state by viewModel.uiState.collectAsState()
                ContactsManagerRoot(state = state, viewModel = viewModel)
            }
        }
    }
}

@Composable
private fun ContactsManagerRoot(
    state: DirectoryUiState,
    viewModel: ContactsViewModel
) {
    val activeTheme = state.prefs.theme
    val bgColor = if (state.prefs.highContrast && !activeTheme.isDark) Color.White else activeTheme.bg
    val surfaceColor = if (state.prefs.highContrast && !activeTheme.isDark) Color.White else activeTheme.surface
    val borderColor = if (state.prefs.highContrast) activeTheme.primaryStrong else activeTheme.border

    MaterialTheme {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(bgColor)
        ) {
            if (!state.authInitialized) {
                SplashView()
            } else {
                DirectoryMainScreen(
                    state = state,
                    viewModel = viewModel,
                    theme = activeTheme,
                    bgColor = bgColor,
                    surfaceColor = surfaceColor,
                    borderColor = borderColor
                )
            }

            AnimatedVisibility(
                visible = state.toastMessage != null,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 86.dp, start = 20.dp, end = 20.dp)
            ) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = Color(0xFF009B72),
                    shadowElevation = 6.dp
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = AppIcons.CheckMark,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(16.dp)
                        )
                        Text(
                            text = state.toastMessage.orEmpty(),
                            color = Color.White,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun SplashView() {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.White),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Surface(
                shape = RoundedCornerShape(22.dp),
                color = Color(0xFFE2ECE9),
                modifier = Modifier.size(76.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = AppIcons.UsersGroup,
                        contentDescription = null,
                        tint = Color(0xFF004D46),
                        modifier = Modifier.size(38.dp)
                    )
                }
            }
            Text(
                text = "دليل الدفعة 40 و41",
                color = Color(0xFF004D46),
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold
            )
            CircularProgressIndicator(
                color = Color(0xFF004D46),
                strokeWidth = 2.5.dp,
                modifier = Modifier.size(22.dp)
            )
        }
    }
}

private fun normalizeAuthEmail(raw: String): String =
    raw.replace(Regex("[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]"), "").trim().lowercase()

private fun mapAuthExceptionAr(e: Exception, defaultMsg: String): String {
    val msgLower = (e.message ?: "").lowercase()
    if (msgLower.contains("resource-exhausted") || msgLower.contains("quota") || msgLower.contains("free daily read")) {
        return "تعذر تحميل بيانات الحساب بسبب تجاوز الحصة اليومية لقاعدة البيانات السحابية (Quota limit exceeded)."
    }
    if (e is FirebaseNetworkException) {
        return "تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت وحاول مرة أخرى."
    }
    if (e is FirebaseAuthException) {
        return when (e.errorCode) {
            "ERROR_INVALID_EMAIL", "ERROR_MISSING_EMAIL" -> "صيغة البريد الإلكتروني غير صحيحة."
            "ERROR_MISSING_PASSWORD" -> "يرجى إدخال كلمة المرور."
            "ERROR_INVALID_CREDENTIAL", "ERROR_INVALID_LOGIN_CREDENTIALS" ->
                "تعذر تسجيل الدخول بهذه البيانات: تأكد من صحة البريد وكلمة المرور. إذا كان حسابك مسجلاً عبر Google أو مهيأً بدعوة مسبقة ولم تُعيّن له كلمة مرور بعد، استخدم «المتابعة بحساب Google» أو «نسيت كلمة المرور؟»."
            "ERROR_WRONG_PASSWORD" ->
                "كلمة المرور غير صحيحة لهذا البريد الإلكتروني. يمكنك المحاولة مجدداً أو استخدام «نسيت كلمة المرور؟»."
            "ERROR_USER_NOT_FOUND" ->
                "لا يوجد حساب مسجل بهذا البريد الإلكتروني. يمكنك إنشاء حساب جديد أو المتابعة بحساب Google."
            "ERROR_OPERATION_NOT_ALLOWED" ->
                "تسجيل الدخول بالبريد الإلكتروني وكلمة المرور غير مفعّل في إعدادات Firebase؛ يمكنك الدخول بحساب Google."
            "ERROR_ACCOUNT_EXISTS_WITH_DIFFERENT_CREDENTIAL", "ERROR_CREDENTIAL_ALREADY_IN_USE" ->
                "هذا البريد مرتبط بطريقة تسجيل دخول أخرى (مثل Google)؛ يرجى الدخول بالطريقة الأصلية."
            "ERROR_USER_DISABLED" -> "تم تعطيل هذا الحساب من قِبل الإدارة في نظام المصادقة."
            "ERROR_EMAIL_ALREADY_IN_USE" -> "هذا البريد الإلكتروني مستخدم مسبقاً."
            "ERROR_WEAK_PASSWORD" -> "كلمة المرور ضعيفة جداً؛ استخدم 6 أحرف على الأقل."
            "ERROR_TOO_MANY_REQUESTS" -> "محاولات كثيرة متكررة؛ انتظر قليلاً ثم أعد المحاولة."
            else -> defaultMsg
        }
    }
    return defaultMsg
}

@Composable
private fun AuthScreen(
    state: DirectoryUiState,
    viewModel: ContactsViewModel,
    theme: AppThemeId,
    reasonMessage: String? = null,
    onDismiss: (() -> Unit)? = null,
    onAuthenticated: (() -> Unit)? = null
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var isRegisterMode by remember { mutableStateOf(false) }
    var displayName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }

    val googleLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode != Activity.RESULT_OK) {
            viewModel.setSigningIn(false)
            return@rememberLauncherForActivityResult
        }
        scope.launch {
            try {
                val task = GoogleSignIn.getSignedInAccountFromIntent(result.data)
                val account = task.getResult(ApiException::class.java)
                val idToken = account.idToken
                if (idToken.isNullOrBlank()) {
                    viewModel.setAuthError("تعذر استلام رمز المصادقة من Google.")
                    return@launch
                }
                val cred = GoogleAuthProvider.getCredential(idToken, null)
                FirebaseAuth.getInstance().signInWithCredential(cred).await()
                viewModel.refreshSessionAndListeners { session ->
                    if (session != null && session.active) {
                        onAuthenticated?.invoke()
                    }
                }
            } catch (_: ApiException) {
                viewModel.setAuthError("تعذر إتمام تسجيل الدخول عبر Google.")
            } catch (e: Exception) {
                viewModel.setAuthError(mapAuthExceptionAr(e, "حدث خطأ أثناء المصادقة عبر Google."))
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .imePadding()
            .navigationBarsPadding()
            .padding(if (onDismiss != null) 0.dp else 20.dp),
        contentAlignment = Alignment.Center
    ) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = theme.surface,
            border = BorderStroke(1.dp, theme.border),
            shadowElevation = 6.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier
                    .padding(20.dp)
                    .verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(11.dp)
            ) {
                if (onDismiss != null) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End
                    ) {
                        IconButton(onClick = onDismiss, modifier = Modifier.size(32.dp)) {
                            Icon(AppIcons.CloseX, contentDescription = "إغلاق", tint = theme.textMuted)
                        }
                    }
                }
                Surface(
                    shape = RoundedCornerShape(18.dp),
                    color = if (theme.isDark) theme.surfaceMuted else Color(0xFFE2ECE9),
                    modifier = Modifier.size(56.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = AppIcons.UsersGroup,
                            contentDescription = null,
                            tint = theme.primaryStrong,
                            modifier = Modifier.size(30.dp)
                        )
                    }
                }
                Text(
                    text = "دليل الدفعة 40 و41",
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold,
                    color = theme.primaryStrong
                )
                if (!reasonMessage.isNullOrBlank()) {
                    Surface(
                        color = Color(0xFFFEF3C7),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = reasonMessage,
                            fontSize = 12.sp,
                            color = Color(0xFF92400E),
                            textAlign = TextAlign.Center,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }
                Text(
                    text = if (isRegisterMode) {
                        "أنشئ حساباً جديداً ليتم تفعيله بعد موافقة المشرف الرئيسي"
                    } else {
                        "سجّل الدخول للوصول إلى التعديل والمشاركة والمزامنة"
                    },
                    fontSize = 13.sp,
                    color = theme.textMuted,
                    textAlign = TextAlign.Center
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    FilterChip(
                        selected = !isRegisterMode,
                        onClick = {
                            isRegisterMode = false
                            viewModel.clearAuthFeedback()
                        },
                        label = {
                            Text(
                                text = "تسجيل الدخول",
                                modifier = Modifier.fillMaxWidth(),
                                textAlign = TextAlign.Center,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = theme.primaryStrong,
                            selectedLabelColor = Color.White
                        ),
                        modifier = Modifier.weight(1f)
                    )
                    FilterChip(
                        selected = isRegisterMode,
                        onClick = {
                            isRegisterMode = true
                            viewModel.clearAuthFeedback()
                        },
                        label = {
                            Text(
                                text = "إنشاء حساب جديد",
                                modifier = Modifier.fillMaxWidth(),
                                textAlign = TextAlign.Center,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = theme.primaryStrong,
                            selectedLabelColor = Color.White
                        ),
                        modifier = Modifier.weight(1f)
                    )
                }

                if (isRegisterMode) {
                    OutlinedTextField(
                        value = displayName,
                        onValueChange = { displayName = it },
                        label = { Text("الاسم الكامل / اسم المستخدم *") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    )
                }

                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("البريد الإلكتروني") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp)
                )

                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("كلمة المرور") },
                    singleLine = true,
                    visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    trailingIcon = {
                        IconButton(onClick = { showPassword = !showPassword }) {
                            Icon(
                                imageVector = AppIcons.EyeContrast,
                                contentDescription = "إظهار أو إخفاء كلمة المرور",
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp)
                )

                if (isRegisterMode) {
                    OutlinedTextField(
                        value = confirmPassword,
                        onValueChange = { confirmPassword = it },
                        label = { Text("تأكيد كلمة المرور *") },
                        singleLine = true,
                        visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    )
                } else {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End
                    ) {
                        TextButton(
                            onClick = {
                                if (FirebaseApp.getApps(context).isEmpty()) {
                                    viewModel.setAuthError("تعذر تهيئة خدمة المصادقة لهذا التطبيق.")
                                    return@TextButton
                                }
                                val target = normalizeAuthEmail(email)
                                if (target.isEmpty() || !target.contains("@")) {
                                    viewModel.setAuthError("أدخل بريدك الإلكتروني أولاً لاستعادة كلمة المرور.")
                                    return@TextButton
                                }
                                viewModel.setSigningIn(true)
                                scope.launch {
                                    try {
                                        FirebaseAuth.getInstance().sendPasswordResetEmail(target).await()
                                        viewModel.setAuthSuccess("تم إرسال رابط استعادة كلمة المرور إلى $target (تحقق من البريد الوارد ورسائل Spam، أو استخدم Google إذا كان الحساب مرتبطاً به).")
                                    } catch (e: Exception) {
                                        viewModel.setAuthError(mapAuthExceptionAr(e, "تعذر إرسال رابط الاستعادة؛ تحقق من البريد الإلكتروني."))
                                    }
                                }
                            }
                        ) {
                            Text("نسيت كلمة المرور؟", fontSize = 12.sp, color = theme.primary)
                        }
                    }
                }

                if (!state.authError.isNullOrBlank()) {
                    Surface(
                        color = Color(0xFFFEE2E2),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = state.authError,
                            color = Color(0xFF991B1B),
                            fontSize = 12.sp,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }

                if (!state.authSuccess.isNullOrBlank()) {
                    Surface(
                        color = Color(0xFFDCFCE7),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = state.authSuccess,
                            color = Color(0xFF166534),
                            fontSize = 12.sp,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }

                Button(
                    onClick = {
                        if (FirebaseApp.getApps(context).isEmpty()) {
                            viewModel.setAuthError("إعدادات Firebase غير مكتملة داخل التطبيق.")
                            return@Button
                        }
                        val eTrim = normalizeAuthEmail(email)
                        if (isRegisterMode) {
                            val nameTrim = displayName.trim()
                            if (nameTrim.length < 2) {
                                viewModel.setAuthError("أدخل اسم المستخدم الكامل (حرفين على الأقل).")
                                return@Button
                            }
                            if (eTrim.isEmpty() || !eTrim.contains("@")) {
                                viewModel.setAuthError("أدخل بريداً إلكترونياً صحيحاً.")
                                return@Button
                            }
                            if (password.length < 6) {
                                viewModel.setAuthError("كلمة المرور يجب أن تكون 6 أحرف على الأقل.")
                                return@Button
                            }
                            if (password != confirmPassword) {
                                viewModel.setAuthError("كلمتا المرور غير متطابقتين.")
                                return@Button
                            }
                            viewModel.setSigningIn(true)
                            scope.launch {
                                try {
                                    val cred = FirebaseAuth.getInstance()
                                        .createUserWithEmailAndPassword(eTrim, password)
                                        .await()
                                    cred.user?.updateProfile(
                                        UserProfileChangeRequest.Builder()
                                            .setDisplayName(nameTrim.take(120))
                                            .build()
                                    )?.await()
                                    viewModel.refreshSessionAndListeners { session ->
                                        if (session != null && !session.active) {
                                            viewModel.setAuthSuccess("تم إنشاء الحساب بنجاح، وهو بانتظار موافقة المشرف الرئيسي لتفعيله.")
                                        } else if (session != null && session.active) {
                                            onAuthenticated?.invoke()
                                        }
                                    }
                                } catch (e: Exception) {
                                    viewModel.setAuthError(mapAuthExceptionAr(e, "تعذر إنشاء الحساب؛ تحقق من البيانات والمحاولة."))
                                }
                            }
                        } else {
                            if (eTrim.isEmpty() || password.isEmpty()) {
                                viewModel.setAuthError("أدخل البريد الإلكتروني وكلمة المرور.")
                                return@Button
                            }
                            viewModel.setSigningIn(true)
                            scope.launch {
                                try {
                                    FirebaseAuth.getInstance().signInWithEmailAndPassword(eTrim, password).await()
                                    viewModel.refreshSessionAndListeners { session ->
                                        if (session != null && session.active) {
                                            onAuthenticated?.invoke()
                                        }
                                    }
                                } catch (e: Exception) {
                                    viewModel.setAuthError(mapAuthExceptionAr(e, "بيانات الدخول غير صحيحة أو تعذر تسجيل الدخول."))
                                }
                            }
                        }
                    },
                    enabled = !state.isSigningIn,
                    colors = ButtonDefaults.buttonColors(containerColor = theme.primaryStrong),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                ) {
                    if (state.isSigningIn) {
                        CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                    } else {
                        Text(
                            text = if (isRegisterMode) "إنشاء الحساب وإرسال طلب التفعيل" else "تسجيل الدخول بالبريد الإلكتروني",
                            color = Color.White,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }

                HorizontalDivider(color = theme.border, modifier = Modifier.padding(vertical = 4.dp))

                OutlinedButton(
                    onClick = {
                        if (FirebaseApp.getApps(context).isEmpty()) {
                            viewModel.setAuthError("إعدادات Firebase غير مكتملة داخل التطبيق.")
                            return@OutlinedButton
                        }
                        viewModel.setSigningIn(true)
                        val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                            .requestIdToken(BuildConfig.WEB_CLIENT_ID)
                            .requestEmail()
                            .build()
                        val client = GoogleSignIn.getClient(context, gso)
                        googleLauncher.launch(client.signInIntent)
                    },
                    enabled = !state.isSigningIn,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, theme.border),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                ) {
                    Text("المتابعة بحساب Google", color = theme.text, fontWeight = FontWeight.Medium)
                }
            }
        }
    }
}

@Composable
private fun DisabledAccountScreen(
    email: String,
    theme: AppThemeId,
    onSignOut: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(theme.bg)
            .padding(24.dp),
        contentAlignment = Alignment.Center
    ) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = theme.surface,
            border = BorderStroke(1.dp, theme.border)
        ) {
            Column(
                modifier = Modifier.padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Text(
                    text = "الحساب بانتظار موافقة المشرف الرئيسي",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = theme.primaryStrong,
                    textAlign = TextAlign.Center
                )
                Text(
                    text = "تم تسجيل الحساب ($email)، ولن يتمكن من الدخول إلى الدليل حتى يوافق المشرف الرئيسي على تفعيله.",
                    fontSize = 13.sp,
                    color = theme.textMuted,
                    textAlign = TextAlign.Center
                )
                Button(
                    onClick = onSignOut,
                    colors = ButtonDefaults.buttonColors(containerColor = theme.primaryStrong)
                ) {
                    Text("العودة لتسجيل الدخول", color = Color.White)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DirectoryMainScreen(
    state: DirectoryUiState,
    viewModel: ContactsViewModel,
    theme: AppThemeId,
    bgColor: Color,
    surfaceColor: Color,
    borderColor: Color
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val listState = rememberLazyListState()

    val session = state.session
    val isAuthorizedActive = session != null && session.active
    val isUserRole = isAuthorizedActive && session!!.role == "user"
    val isAdminOrAbove = isAuthorizedActive && (session!!.role == "admin" || session.role == "super_admin")
    val isSuperAdmin = isAuthorizedActive && session!!.role == "super_admin"

    val selectedIds = remember { mutableStateListOf<String>() }
    val selectionMode = selectedIds.isNotEmpty()

    var showAuthDialog by remember { mutableStateOf(false) }
    var authGateMessage by remember { mutableStateOf<String?>(null) }
    var dismissPendingBanner by remember { mutableStateOf(false) }

    fun requireAuthorizedAction(
        requireAdmin: Boolean = false,
        reason: String? = null,
        onAllowed: () -> Unit
    ) {
        if (session == null) {
            authGateMessage = reason ?: "سجّل الدخول بحساب مفعّل لتنفيذ هذا الإجراء."
            viewModel.clearAuthFeedback()
            showAuthDialog = true
            return
        }
        if (!session.active) {
            viewModel.showToast("الحساب بانتظار موافقة المشرف الرئيسي لتفعيل الصلاحيات.")
            return
        }
        if (requireAdmin && session.role == "user") {
            viewModel.showToast("هذا الإجراء متاح للمشرفين فقط.")
            return
        }
        onAllowed()
    }

    var showGeoFilters by remember { mutableStateOf(false) }
    var showOverflowMenu by remember { mutableStateOf(false) }
    var showSortDialog by remember { mutableStateOf(false) }
    var showThemesDialog by remember { mutableStateOf(false) }
    var showRequestsDialog by remember { mutableStateOf(false) }
    var showExportDialogFor by remember { mutableStateOf<List<ContactEntity>?>(null) }
    var showBatchStatsDialog by remember { mutableStateOf(false) }
    var showAppUpdateDialog by remember { mutableStateOf(false) }
    var showSuperAdminUpdateDialog by remember { mutableStateOf(false) }
    var selectedContactForDetails by remember { mutableStateOf<ContactEntity?>(null) }
    var editingContact by remember { mutableStateOf<ContactEntity?>(null) }
    var showContactEditor by remember { mutableStateOf(false) }
    var confirmDeleteTargets by remember { mutableStateOf<List<ContactEntity>?>(null) }

    val unknownSourcesLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) {
        viewModel.retryLaunchApkInstall { launchRes ->
            when (launchRes) {
                is InstallLaunchResult.Launched -> Unit
                is InstallLaunchResult.NeedsUnknownSourcesPermission -> {
                    viewModel.showToast("يرجى تفعيل السماح بتثبيت التطبيقات من هذا المصدر لإكمال التحديث")
                }
                is InstallLaunchResult.Failed -> viewModel.showToast(launchRes.reason)
            }
        }
    }

    val triggerVerifiedApkInstall: () -> Unit = {
        viewModel.downloadVerifiedApk { launchRes ->
            when (launchRes) {
                is InstallLaunchResult.Launched -> Unit
                is InstallLaunchResult.NeedsUnknownSourcesPermission -> {
                    unknownSourcesLauncher.launch(launchRes.settingsIntent)
                }
                is InstallLaunchResult.Failed -> viewModel.showToast(launchRes.reason)
            }
        }
    }

    val baseFontScale = when (state.prefs.fontSize) {
        "sm" -> 0.9f
        "lg" -> 1.15f
        else -> 1f
    }
    val cardPadV = when (state.prefs.cardDensity) {
        "compact" -> 9.dp
        "spacious" -> 17.dp
        else -> 13.dp
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            ModalDrawerSheet(
                drawerContainerColor = surfaceColor,
                modifier = Modifier.width(290.dp)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxHeight()
                        .verticalScroll(rememberScrollState())
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Surface(
                        color = if (theme.isDark) theme.surfaceMuted else Color(0xFFE2ECE9),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text(
                                text = when {
                                    session == null -> "وضع الزائر"
                                    else -> session.displayName.ifBlank { session.email }
                                },
                                fontWeight = FontWeight.Bold,
                                color = if (theme.isDark) theme.text else Color(0xFF004D46),
                                fontSize = 15.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = when {
                                    session == null -> "تصفح محلي للدليل المخزن"
                                    !session.active -> "بانتظار موافقة المشرف الرئيسي"
                                    session.role == "super_admin" -> "المشرف الرئيسي"
                                    session.role == "admin" -> "مسؤول التحرير"
                                    else -> "مستخدم قراءة واقتراح"
                                },
                                fontSize = 12.sp,
                                color = if (session != null && !session.active) Color(0xFFB45309)
                                else if (theme.isDark) theme.primaryStrong else Color(0xFF0F766E)
                            )
                            if (session == null) {
                                Button(
                                    onClick = {
                                        scope.launch { drawerState.close() }
                                        authGateMessage = null
                                        viewModel.clearAuthFeedback()
                                        showAuthDialog = true
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = theme.primaryStrong),
                                    shape = RoundedCornerShape(10.dp),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text("تسجيل الدخول / إنشاء حساب", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }

                    Spacer(Modifier.height(4.dp))

                    NavigationDrawerItem(
                        label = { Text("الرئيسية (${state.totalCount})") },
                        selected = true,
                        icon = { Icon(AppIcons.UsersGroup, null, modifier = Modifier.size(18.dp)) },
                        onClick = { scope.launch { drawerState.close() } }
                    )

                    NavigationDrawerItem(
                        label = { Text("طلبات تعديل البيانات") },
                        selected = false,
                        icon = { Icon(AppIcons.RequestsClipboard, null, modifier = Modifier.size(18.dp)) },
                        badge = if (isAuthorizedActive && state.pendingRequestsCount > 0) {
                            { Badge { Text("${state.pendingRequestsCount}") } }
                        } else null,
                        onClick = {
                            scope.launch { drawerState.close() }
                            requireAuthorizedAction(reason = "سجّل الدخول لعرض أو إرسال طلبات تعديل البيانات.") {
                                showRequestsDialog = true
                            }
                        }
                    )

                    NavigationDrawerItem(
                        label = { Text("المظهر والألوان") },
                        selected = false,
                        icon = { Icon(AppIcons.PaletteIcon, null, modifier = Modifier.size(18.dp)) },
                        onClick = {
                            scope.launch { drawerState.close() }
                            showThemesDialog = true
                        }
                    )

                    NavigationDrawerItem(
                        label = { Text("تصدير البيانات (${state.contacts.size})") },
                        selected = false,
                        icon = { Icon(AppIcons.ExportDownload, null, modifier = Modifier.size(18.dp)) },
                        onClick = {
                            scope.launch { drawerState.close() }
                            requireAuthorizedAction(reason = "سجّل الدخول لتصدير بيانات جهات الاتصال.") {
                                showExportDialogFor = state.contacts
                            }
                        }
                    )

                    NavigationDrawerItem(
                        label = {
                            Column {
                                Text("التحقق من تحديثات التطبيق")
                                Text(
                                    text = "الإصدار الحالي ${BuildConfig.VERSION_NAME}",
                                    fontSize = 11.sp,
                                    color = theme.textMuted
                                )
                            }
                        },
                        selected = false,
                        icon = { Icon(AppIcons.SyncRefresh, null, modifier = Modifier.size(18.dp)) },
                        badge = if (state.appUpdateEvaluation.hasUpdate) {
                            { Badge { Text("جديد") } }
                        } else null,
                        onClick = {
                            scope.launch { drawerState.close() }
                            viewModel.checkForAppUpdatesManual {
                                showAppUpdateDialog = true
                            }
                        }
                    )

                    if (isSuperAdmin) {
                        NavigationDrawerItem(
                            label = { Text("فتح الموقع السحابي") },
                            selected = false,
                            icon = { Icon(AppIcons.ThreeCircleShare, null, modifier = Modifier.size(18.dp)) },
                            onClick = {
                                scope.launch { drawerState.close() }
                                runCatching {
                                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.CLOUD_APP_URL)))
                                }.onFailure {
                                    viewModel.showToast("تعذر فتح المتصفح للموقع السحابي")
                                }
                            }
                        )

                        NavigationDrawerItem(
                            label = { Text("إدارة تحديثات التطبيق (APK)") },
                            selected = false,
                            icon = { Icon(AppIcons.SquareEdit, null, modifier = Modifier.size(18.dp)) },
                            onClick = {
                                scope.launch { drawerState.close() }
                                showSuperAdminUpdateDialog = true
                            }
                        )

                        NavigationDrawerItem(
                            label = { Text("ملخص إحصائي للدفعات") },
                            selected = false,
                            icon = { Icon(AppIcons.FilterSliders, null, modifier = Modifier.size(18.dp)) },
                            onClick = {
                                scope.launch { drawerState.close() }
                                showBatchStatsDialog = true
                            }
                        )
                    }

                    if (session != null) {
                        Spacer(Modifier.height(16.dp))
                        HorizontalDivider(color = borderColor)
                        TextButton(
                            onClick = {
                                scope.launch { drawerState.close() }
                                selectedIds.clear()
                                viewModel.signOut()
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = "تسجيل الخروج",
                                color = Color(0xFFDC2626),
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }
        }
    ) {
        Scaffold(
            containerColor = bgColor,
            topBar = {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = surfaceColor,
                        titleContentColor = theme.text
                    ),
                    navigationIcon = {
                        IconButton(onClick = { scope.launch { drawerState.open() } }) {
                            Icon(AppIcons.MenuHamburger, contentDescription = "القائمة", tint = theme.text)
                        }
                    },
                    title = {
                        Text(
                            text = if (selectionMode) "تم تحديد ${selectedIds.size}" else "دليل الدفعة 40 و41",
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    },
                    actions = {
                        if (selectionMode) {
                            IconButton(onClick = { selectedIds.clear() }) {
                                Icon(AppIcons.CloseX, contentDescription = "إلغاء التحديد", tint = theme.text)
                            }
                        } else {
                            IconButton(onClick = {
                                requireAuthorizedAction(reason = "سجّل الدخول لمزامنة التحديثات السحابية.") {
                                    viewModel.forceSyncNow()
                                }
                            }) {
                                if (state.isSyncing) {
                                    CircularProgressIndicator(
                                        modifier = Modifier.size(18.dp),
                                        strokeWidth = 2.dp,
                                        color = theme.primaryStrong
                                    )
                                } else {
                                    Icon(AppIcons.SyncRefresh, contentDescription = "مزامنة", tint = theme.primaryStrong)
                                }
                            }
                            Box {
                                IconButton(onClick = { showOverflowMenu = true }) {
                                    Icon(AppIcons.MoreDots, contentDescription = "إعدادات العرض", tint = theme.text)
                                }
                                DropdownMenu(
                                    expanded = showOverflowMenu,
                                    onDismissRequest = { showOverflowMenu = false }
                                ) {
                                    DropdownMenuItem(
                                        text = {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                modifier = Modifier.fillMaxWidth()
                                            ) {
                                                Text("إظهار شريط النتائج", fontSize = 13.sp)
                                                Spacer(Modifier.width(12.dp))
                                                Switch(
                                                    checked = state.prefs.showResultsBar,
                                                    onCheckedChange = { viewModel.setDisplayToggles(resultsBar = it) }
                                                )
                                            }
                                        },
                                        onClick = { viewModel.setDisplayToggles(resultsBar = !state.prefs.showResultsBar) }
                                    )
                                    DropdownMenuItem(
                                        text = {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                modifier = Modifier.fillMaxWidth()
                                            ) {
                                                Text("إظهار شارة عدد الجهات", fontSize = 13.sp)
                                                Spacer(Modifier.width(12.dp))
                                                Switch(
                                                    checked = state.prefs.showCountBadge,
                                                    onCheckedChange = { viewModel.setDisplayToggles(countBadge = it) }
                                                )
                                            }
                                        },
                                        onClick = { viewModel.setDisplayToggles(countBadge = !state.prefs.showCountBadge) }
                                    )
                                    DropdownMenuItem(
                                        text = {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                modifier = Modifier.fillMaxWidth()
                                            ) {
                                                Text("العدد داخل شريط البحث", fontSize = 13.sp)
                                                Spacer(Modifier.width(12.dp))
                                                Switch(
                                                    checked = state.prefs.showCountInSearch,
                                                    onCheckedChange = { viewModel.setDisplayToggles(countSearch = it) }
                                                )
                                            }
                                        },
                                        onClick = { viewModel.setDisplayToggles(countSearch = !state.prefs.showCountInSearch) }
                                    )
                                    HorizontalDivider()
                                    DropdownMenuItem(
                                        text = {
                                            Column {
                                                Text("حجم الخط", fontSize = 12.sp, color = theme.textMuted)
                                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                    listOf("sm" to "صغير", "md" to "متوسط", "lg" to "كبير").forEach { (id, lbl) ->
                                                        FilterChip(
                                                            selected = state.prefs.fontSize == id,
                                                            onClick = { viewModel.setFontSize(id) },
                                                            label = { Text(lbl, fontSize = 11.sp) }
                                                        )
                                                    }
                                                }
                                            }
                                        },
                                        onClick = {}
                                    )
                                    DropdownMenuItem(
                                        text = {
                                            Column {
                                                Text("حجم البطاقات", fontSize = 12.sp, color = theme.textMuted)
                                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                    listOf("compact" to "مضغوط", "comfortable" to "مريح", "spacious" to "واسع").forEach { (id, lbl) ->
                                                        FilterChip(
                                                            selected = state.prefs.cardDensity == id,
                                                            onClick = { viewModel.setCardDensity(id) },
                                                            label = { Text(lbl, fontSize = 11.sp) }
                                                        )
                                                    }
                                                }
                                            }
                                        },
                                        onClick = {}
                                    )
                                }
                            }
                        }
                    }
                )
            },
            floatingActionButton = {
                FloatingActionButton(
                    onClick = {
                        requireAuthorizedAction(reason = "سجّل الدخول لإضافة جهة اتصال أو اقتراح تعديل.") {
                            editingContact = null
                            showContactEditor = true
                        }
                    },
                    containerColor = theme.primaryStrong,
                    contentColor = Color.White,
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Icon(
                        imageVector = AppIcons.PlusAdd,
                        contentDescription = if (isUserRole) "اقتراح جهة اتصال" else "إضافة جهة اتصال"
                    )
                }
            }
        ) { innerPadding ->
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            ) {
                if (session != null && !session.active && !dismissPendingBanner) {
                    Surface(
                        color = Color(0xFFFEF3C7),
                        border = BorderStroke(1.dp, Color(0xFFF59E0B)),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 6.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = "حسابك (${session.email}) بانتظار موافقة المشرف الرئيسي — تتصفح النسخة المحلية حالياً.",
                                fontSize = 11.sp,
                                color = Color(0xFF92400E),
                                modifier = Modifier.weight(1f)
                            )
                            IconButton(
                                onClick = { dismissPendingBanner = true },
                                modifier = Modifier.size(26.dp)
                            ) {
                                Icon(AppIcons.CloseX, contentDescription = "إخفاء", tint = Color(0xFF92400E), modifier = Modifier.size(15.dp))
                            }
                        }
                    }
                }
                val updateCfg = state.appUpdateConfig
                val updateEval = state.appUpdateEvaluation
                if (updateCfg != null && updateEval.shouldShowNotice) {
                    Surface(
                        color = if (updateEval.isMandatory) Color(0xFFFEF2F2) else Color(0xFFECFDF5),
                        border = BorderStroke(
                            1.dp,
                            if (updateEval.isMandatory) Color(0xFFFCA5A5) else Color(0xFF6EE7B7)
                        ),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 6.dp)
                            .clickable { showAppUpdateDialog = true }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = if (updateEval.isMandatory) {
                                        "تحديث إلزامي متاح (v${updateCfg.versionName})"
                                    } else {
                                        "يتوفر إصدار جديد (${updateCfg.versionName})"
                                    },
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (updateEval.isMandatory) Color(0xFF991B1B) else Color(0xFF065F46)
                                )
                                if (updateCfg.changelog.isNotBlank()) {
                                    Text(
                                        text = updateCfg.changelog,
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        color = if (updateEval.isMandatory) Color(0xFFB91C1C) else Color(0xFF047857)
                                    )
                                }
                            }
                            Button(
                                onClick = { showAppUpdateDialog = true },
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = if (updateEval.isMandatory) Color(0xFFDC2626) else Color(0xFF059669)
                                ),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                            ) {
                                Text("تحديث", fontSize = 11.sp, color = Color.White)
                            }
                            if (!updateEval.isMandatory) {
                                IconButton(
                                    onClick = { viewModel.dismissOptionalUpdate() },
                                    modifier = Modifier.size(28.dp)
                                ) {
                                    Icon(AppIcons.CloseX, contentDescription = "إخفاء", tint = Color(0xFF047857), modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }

                // Search Bar + Sort + Geo Filter Toggle
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(surfaceColor)
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedTextField(
                            value = state.searchQuery,
                            onValueChange = { viewModel.setSearchQuery(it) },
                            placeholder = { Text("ابحث بالاسم أو الهاتف أو العنوان...", fontSize = 13.sp) },
                            leadingIcon = {
                                Icon(AppIcons.SearchGlass, null, modifier = Modifier.size(18.dp), tint = theme.textMuted)
                            },
                            trailingIcon = {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    if (state.prefs.showCountInSearch) {
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = theme.surfaceMuted,
                                            modifier = Modifier.padding(end = 4.dp)
                                        ) {
                                            Text(
                                                text = "${state.contacts.size}",
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = theme.primaryStrong,
                                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                                            )
                                        }
                                    }
                                    if (state.searchQuery.isNotEmpty()) {
                                        IconButton(onClick = { viewModel.setSearchQuery("") }, modifier = Modifier.size(30.dp)) {
                                            Icon(AppIcons.CloseX, "مسح", modifier = Modifier.size(15.dp))
                                        }
                                    }
                                }
                            },
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                unfocusedBorderColor = borderColor,
                                focusedBorderColor = theme.primaryStrong
                            ),
                            modifier = Modifier.weight(1f)
                        )

                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, borderColor),
                            color = surfaceColor,
                            modifier = Modifier
                                .size(48.dp)
                                .clickable { showSortDialog = true }
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(AppIcons.SortArrows, "الترتيب", tint = theme.primaryStrong, modifier = Modifier.size(20.dp))
                            }
                        }

                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(
                                1.dp,
                                if (showGeoFilters || state.filterGovernorate.isNotEmpty()) theme.primaryStrong else borderColor
                            ),
                            color = if (showGeoFilters || state.filterGovernorate.isNotEmpty()) {
                                if (theme.isDark) theme.surfaceMuted else Color(0xFFE2ECE9)
                            } else surfaceColor,
                            modifier = Modifier
                                .size(48.dp)
                                .clickable { showGeoFilters = !showGeoFilters }
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(AppIcons.FilterSliders, "تصفية جغرافية", tint = theme.primaryStrong, modifier = Modifier.size(20.dp))
                            }
                        }
                    }

                    // Batch Filter Tabs Strip (41 -> 40 -> others)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        FilterChip(
                            selected = state.filterBatch.isEmpty(),
                            onClick = { viewModel.setBatchFilter("") },
                            label = { Text("الكل", fontSize = 12.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = theme.primaryStrong,
                                selectedLabelColor = Color.White
                            )
                        )
                        state.allBatches.forEach { batch ->
                            FilterChip(
                                selected = state.filterBatch == batch,
                                onClick = { viewModel.setBatchFilter(if (state.filterBatch == batch) "" else batch) },
                                label = { Text("الدفعة $batch", fontSize = 12.sp) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = theme.primaryStrong,
                                    selectedLabelColor = Color.White
                                )
                            )
                        }
                    }

                    // 3-Level Geo Filters (NO Country dropdown)
                    AnimatedVisibility(visible = showGeoFilters) {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            GeoFilterDropdown(
                                label = "المحافظة",
                                selected = state.filterGovernorate,
                                options = state.availableFilterGovernorates,
                                onSelect = { viewModel.setGovernorateFilter(it) }
                            )
                            if (state.filterGovernorate.isNotEmpty() && state.availableFilterDistricts.isNotEmpty()) {
                                GeoFilterDropdown(
                                    label = if (state.filterGovernorate in YemenData.EXCEPTION_GOVERNORATES) "المحافظة / المدينة" else "المديرية",
                                    selected = state.filterDistrict,
                                    options = state.availableFilterDistricts,
                                    onSelect = { viewModel.setDistrictFilter(it) }
                                )
                            }
                            if (state.filterDistrict.isNotEmpty() && state.availableFilterSubDistricts.isNotEmpty()) {
                                GeoFilterDropdown(
                                    label = "العزلة / المنطقة",
                                    selected = state.filterSubDistrict,
                                    options = state.availableFilterSubDistricts,
                                    onSelect = { viewModel.setSubDistrictFilter(it) }
                                )
                            }
                            if (state.filterGovernorate.isNotEmpty() || state.filterDistrict.isNotEmpty() || state.filterSubDistrict.isNotEmpty()) {
                                TextButton(onClick = { viewModel.clearFilters() }) {
                                    Text("مسح الفلاتر الجغرافية", fontSize = 12.sp, color = Color(0xFFDC2626))
                                }
                            }
                        }
                    }
                }

                // Results Bar
                if (state.prefs.showResultsBar) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(theme.surfaceMuted)
                            .padding(horizontal = 14.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = state.sortOrder.labelAr,
                            fontSize = 11.sp,
                            color = theme.textMuted
                        )
                        if (state.prefs.showCountBadge) {
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = surfaceColor,
                                border = BorderStroke(1.dp, borderColor)
                            ) {
                                Text(
                                    text = "النتائج: ${state.contacts.size} / ${state.totalCount}",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = theme.primaryStrong,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }
                }

                // Selection Action Bar
                AnimatedVisibility(visible = selectionMode) {
                    val selectedContacts = remember(selectedIds.toList(), state.contacts) {
                        state.contacts.filter { it.id in selectedIds }
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(if (theme.isDark) theme.surfaceMuted else Color(0xFFE2ECE9))
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Button(
                            onClick = {
                                requireAuthorizedAction(reason = "سجّل الدخول لمشاركة جهات الاتصال عبر واتساب.") {
                                    val ok = VcfShareAndExport.shareToWhatsAppDirect(context, selectedContacts)
                                    if (!ok) viewModel.showToast("تطبيق واتساب غير مثبت على الجهاز")
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF004D46)),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Text("مشاركة واتساب (${selectedContacts.size})", fontSize = 12.sp, color = Color.White)
                        }
                        OutlinedButton(
                            onClick = {
                                requireAuthorizedAction(reason = "سجّل الدخول لتصدير جهات الاتصال.") {
                                    showExportDialogFor = selectedContacts
                                }
                            },
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Text("تصدير", fontSize = 12.sp)
                        }
                        if (isAdminOrAbove) {
                            OutlinedButton(
                                onClick = {
                                    requireAuthorizedAction(requireAdmin = true) {
                                        confirmDeleteTargets = selectedContacts
                                    }
                                },
                                border = BorderStroke(1.dp, Color(0xFFDC2626)),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                            ) {
                                Text("حذف", fontSize = 12.sp, color = Color(0xFFDC2626))
                            }
                        }
                    }
                }

                // Main Content: Contact List + Alphabet Index Bar
                Box(modifier = Modifier.weight(1f)) {
                    if (state.contacts.isEmpty()) {
                        Box(
                            modifier = Modifier.fillMaxSize(),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(
                                    text = "لا توجد جهات اتصال مطابقة",
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = theme.textMuted
                                )
                                if (state.searchQuery.isNotEmpty() || state.filterBatch.isNotEmpty() || state.filterGovernorate.isNotEmpty()) {
                                    TextButton(onClick = {
                                        viewModel.setSearchQuery("")
                                        viewModel.clearFilters()
                                    }) {
                                        Text("إعادة ضبط البحث والفلاتر")
                                    }
                                }
                            }
                        }
                    } else {
                        LazyColumn(
                            state = listState,
                            contentPadding = PaddingValues(
                                start = 12.dp,
                                end = 12.dp,
                                top = 10.dp,
                                bottom = 86.dp
                            ),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.fillMaxSize()
                        ) {
                            items(state.contacts, key = { it.id }) { contact ->
                                val isSelected = contact.id in selectedIds
                                ContactListCard(
                                    contact = contact,
                                    isSelected = isSelected,
                                    selectionMode = selectionMode,
                                    theme = theme,
                                    surfaceColor = surfaceColor,
                                    borderColor = borderColor,
                                    fontScale = baseFontScale,
                                    padV = cardPadV,
                                    onToggleSelect = {
                                        requireAuthorizedAction(reason = "سجّل الدخول لاستخدام التحديد المتعدد ومشاركة جهات الاتصال.") {
                                            if (isSelected) selectedIds.remove(contact.id)
                                            else selectedIds.add(contact.id)
                                        }
                                    },
                                    onOpenDetails = { selectedContactForDetails = contact },
                                    onShareWhatsApp = {
                                        requireAuthorizedAction(reason = "سجّل الدخول لمشاركة بيانات جهة الاتصال عبر واتساب.") {
                                            val ok = VcfShareAndExport.shareToWhatsAppDirect(context, listOf(contact))
                                            if (!ok) viewModel.showToast("تطبيق واتساب غير مثبت على الجهاز")
                                        }
                                    },
                                    onEdit = {
                                        requireAuthorizedAction(reason = "سجّل الدخول لتعديل أو اقتراح تعديل جهة الاتصال.") {
                                            editingContact = contact
                                            showContactEditor = true
                                        }
                                    },
                                    onDial = { phone ->
                                        val dialIntent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phone"))
                                        context.startActivity(dialIntent)
                                    },
                                    onCopyPhone = { phone ->
                                        copyToClipboard(context, phone)
                                        viewModel.showToast("تم نسخه إلى الحافظة")
                                    }
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    // Dialogs
    selectedContactForDetails?.let { c ->
        ContactDetailsDialog(
            contact = c,
            isUserRole = isUserRole,
            canDelete = isAdminOrAbove,
            theme = theme,
            surfaceColor = surfaceColor,
            borderColor = borderColor,
            onDismiss = { selectedContactForDetails = null },
            onEdit = {
                requireAuthorizedAction(reason = "سجّل الدخول لتعديل أو اقتراح تعديل جهة الاتصال.") {
                    selectedContactForDetails = null
                    editingContact = c
                    showContactEditor = true
                }
            },
            onShareWhatsApp = {
                requireAuthorizedAction(reason = "سجّل الدخول لمشاركة بيانات جهة الاتصال عبر واتساب.") {
                    val ok = VcfShareAndExport.shareToWhatsAppDirect(context, listOf(c))
                    if (!ok) viewModel.showToast("تطبيق واتساب غير مثبت على الجهاز")
                }
            },
            onExportSingle = {
                requireAuthorizedAction(reason = "سجّل الدخول لتصدير بيانات جهة الاتصال.") {
                    selectedContactForDetails = null
                    showExportDialogFor = listOf(c)
                }
            },
            onDelete = {
                requireAuthorizedAction(requireAdmin = true) {
                    selectedContactForDetails = null
                    confirmDeleteTargets = listOf(c)
                }
            },
            onCopyPhone = { phone ->
                copyToClipboard(context, phone)
                viewModel.showToast("تم نسخه إلى الحافظة")
            }
        )
    }

    if (showContactEditor) {
        ContactEditorDialog(
            existing = editingContact,
            isUserRole = isUserRole,
            districts = state.districts,
            allContacts = state.allContacts,
            geoNodes = state.geoNodes,
            theme = theme,
            surfaceColor = surfaceColor,
            onDismiss = { showContactEditor = false },
            onSave = { name, batch, gov, dist, subDist, village, street, email, wa, fb, ig, phones, customFields ->
                viewModel.saveOrRequestContact(
                    existing = editingContact,
                    name = name,
                    batchNumber = batch,
                    governorate = gov,
                    district = dist,
                    subDistrict = subDist,
                    village = village,
                    street = street,
                    email = email,
                    whatsapp = wa,
                    facebook = fb,
                    instagram = ig,
                    phones = phones,
                    customFields = customFields
                )
                showContactEditor = false
            }
        )
    }

    if (showAuthDialog) {
        Dialog(
            onDismissRequest = {
                viewModel.clearAuthFeedback()
                showAuthDialog = false
            },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(0.94f)
                    .heightIn(max = 720.dp)
            ) {
                AuthScreen(
                    state = state,
                    viewModel = viewModel,
                    theme = theme,
                    reasonMessage = authGateMessage,
                    onDismiss = {
                        viewModel.clearAuthFeedback()
                        showAuthDialog = false
                    },
                    onAuthenticated = {
                        showAuthDialog = false
                    }
                )
            }
        }
    }

    if (showSortDialog) {
        AlertDialog(
            onDismissRequest = { showSortDialog = false },
            title = { Text("ترتيب جهات الاتصال", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    SortOrder.entries.forEach { order ->
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    viewModel.setSortOrder(order)
                                    showSortDialog = false
                                }
                                .padding(vertical = 4.dp)
                        ) {
                            RadioButton(
                                selected = state.sortOrder == order,
                                onClick = {
                                    viewModel.setSortOrder(order)
                                    showSortDialog = false
                                }
                            )
                            Text(order.labelAr, fontSize = 14.sp)
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showSortDialog = false }) { Text("إغلاق") }
            }
        )
    }

    if (showThemesDialog) {
        ThemePickerDialog(
            currentTheme = state.prefs.theme,
            highContrast = state.prefs.highContrast,
            onSelectTheme = { viewModel.setTheme(it) },
            onToggleContrast = { viewModel.toggleContrast() },
            onDismiss = { showThemesDialog = false }
        )
    }

    if (showRequestsDialog && isAuthorizedActive) {
        ChangeRequestsDialog(
            requests = state.changeRequests,
            isAdmin = isAdminOrAbove,
            theme = theme,
            surfaceColor = surfaceColor,
            borderColor = borderColor,
            onReview = { req, decision, note ->
                viewModel.reviewChangeRequest(req, decision, note)
            },
            onDismiss = { showRequestsDialog = false }
        )
    }

    showExportDialogFor?.let { targets ->
        AlertDialog(
            onDismissRequest = { showExportDialogFor = null },
            title = { Text("تصدير (${targets.size} جهة اتصال)", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    ExportFormat.entries.forEach { fmt ->
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.dp, borderColor),
                            color = surfaceColor,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    VcfShareAndExport.exportAndShare(context, targets, fmt)
                                    viewModel.logExport(fmt.ext.uppercase(), targets.size)
                                    showExportDialogFor = null
                                }
                        ) {
                            Text(
                                text = fmt.labelAr,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                                color = theme.text,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showExportDialogFor = null }) { Text("إلغاء") }
            }
        )
    }

    if (showBatchStatsDialog) {
        val grouped = remember(state.allContacts) {
            state.allContacts.groupBy { it.batchNumber.ifBlank { "بدون دفعة" } }
                .entries.sortedByDescending { it.value.size }
        }
        AlertDialog(
            onDismissRequest = { showBatchStatsDialog = false },
            title = { Text("ملخص إحصائي للدفعات", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    grouped.forEach { (batch, list) ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("الدفعة $batch", fontWeight = FontWeight.Medium)
                            Text("${list.size} جهة", color = theme.primaryStrong, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showBatchStatsDialog = false }) { Text("إغلاق") }
            }
        )
    }

    confirmDeleteTargets?.let { targets ->
        AlertDialog(
            onDismissRequest = { confirmDeleteTargets = null },
            title = { Text("تأكيد النقل إلى سلة المحذوفات", fontWeight = FontWeight.Bold) },
            text = { Text("سيتم نقل ${targets.size} جهة اتصال إلى سلة المحذوفات ويمكن استعادتها من لوحة الإدارة.") },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFDC2626)),
                    onClick = {
                        viewModel.deleteContacts(targets)
                        selectedIds.clear()
                        confirmDeleteTargets = null
                    }
                ) {
                    Text("حذف", color = Color.White)
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmDeleteTargets = null }) { Text("إلغاء") }
            }
        )
    }

    val activeUpdateConfig = state.appUpdateConfig
    val activeUpdateEval = state.appUpdateEvaluation
    if (activeUpdateConfig != null && ((activeUpdateEval.isMandatory && activeUpdateEval.hasUpdate) || showAppUpdateDialog)) {
        AppUpdateNoticeDialog(
            config = activeUpdateConfig,
            evaluation = activeUpdateEval,
            downloadProgress = state.apkDownloadProgress,
            downloadError = state.apkDownloadError,
            theme = theme,
            surfaceColor = surfaceColor,
            borderColor = borderColor,
            onDownloadAndInstall = triggerVerifiedApkInstall,
            onDismissOptional = {
                viewModel.clearApkDownloadError()
                viewModel.dismissOptionalUpdate()
                showAppUpdateDialog = false
            },
            onClosePreviewOnly = {
                viewModel.clearApkDownloadError()
                showAppUpdateDialog = false
            }
        )
    }

    if (showSuperAdminUpdateDialog && isSuperAdmin) {
        SuperAdminAppUpdateDialog(
            current = state.appUpdateConfig,
            isPublishing = state.isPublishingUpdate,
            theme = theme,
            surfaceColor = surfaceColor,
            borderColor = borderColor,
            onPublish = { vName, vCode, apkUrl, sha256, changelog, updateType, minSupported, isActive, onDone ->
                viewModel.publishAppUpdate(
                    versionName = vName,
                    versionCode = vCode,
                    apkUrl = apkUrl,
                    sha256 = sha256,
                    changelog = changelog,
                    updateType = updateType,
                    minSupportedVersionCode = minSupported,
                    isActive = isActive,
                    onDone = onDone
                )
            },
            onDeactivate = { onDone ->
                viewModel.deactivateAppUpdate(onDone)
            },
            onDismiss = { showSuperAdminUpdateDialog = false }
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ContactListCard(
    contact: ContactEntity,
    isSelected: Boolean,
    selectionMode: Boolean,
    theme: AppThemeId,
    surfaceColor: Color,
    borderColor: Color,
    fontScale: Float,
    padV: androidx.compose.ui.unit.Dp,
    onToggleSelect: () -> Unit,
    onOpenDetails: () -> Unit,
    onShareWhatsApp: () -> Unit,
    onEdit: () -> Unit,
    onDial: (String) -> Unit,
    onCopyPhone: (String) -> Unit
) {
    val addressText = remember(
        contact.governorate,
        contact.district,
        contact.subDistrict,
        contact.village,
        contact.street
    ) {
        VcfShareAndExport.formatFullAddress(contact)
    }
    val batchNum = contact.batchNumber.trim()
    val hasMetaBar = addressText.isNotEmpty() || batchNum.isNotEmpty()

    val batchColors = if (batchNum == "41") {
        Color(0xFFDCFCE7) to Color(0xFF166534)
    } else {
        Color(0xFFE0F2FE) to Color(0xFF075985)
    }

    Surface(
        shape = RoundedCornerShape(16.dp),
        color = surfaceColor,
        border = BorderStroke(
            width = if (isSelected) 2.dp else 1.dp,
            color = if (isSelected) theme.primaryStrong else borderColor
        ),
        shadowElevation = 2.dp,
        modifier = Modifier
            .fillMaxWidth()
            .combinedClickable(
                onClick = {
                    if (selectionMode) onToggleSelect() else onOpenDetails()
                },
                onLongClick = { onToggleSelect() }
            )
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = padV),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    if (selectionMode) {
                        Checkbox(checked = isSelected, onCheckedChange = { onToggleSelect() })
                    }
                    Text(
                        text = contact.name,
                        fontSize = (16 * fontScale).sp,
                        fontWeight = FontWeight.Bold,
                        color = theme.text,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false)
                    )
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onShareWhatsApp, modifier = Modifier.size(34.dp)) {
                        Icon(
                            imageVector = AppIcons.ThreeCircleShare,
                            contentDescription = "مشاركة عبر واتساب",
                            tint = theme.primaryStrong,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                    IconButton(onClick = onEdit, modifier = Modifier.size(34.dp)) {
                        Icon(
                            imageVector = AppIcons.SquareEdit,
                            contentDescription = "تعديل",
                            tint = theme.textMuted,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }

            if (hasMetaBar) {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = theme.surfaceMuted,
                    border = BorderStroke(1.dp, borderColor),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    FlowRow(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 7.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        if (addressText.isNotEmpty()) {
                            Row(
                                verticalAlignment = Alignment.Top,
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                                modifier = Modifier.weight(1f, fill = false)
                            ) {
                                Icon(
                                    imageVector = AppIcons.LocationPin,
                                    contentDescription = "العنوان",
                                    tint = theme.accent,
                                    modifier = Modifier
                                        .padding(top = 2.dp)
                                        .size(14.dp)
                                )
                                Text(
                                    text = addressText,
                                    fontSize = (12 * fontScale).sp,
                                    color = theme.textMuted,
                                    lineHeight = (18 * fontScale).sp
                                )
                            }
                        }
                        if (batchNum.isNotEmpty()) {
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = batchColors.first
                            ) {
                                Text(
                                    text = "الدفعة $batchNum",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = batchColors.second,
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }
                }
            }

            contact.phones.forEach { phone ->
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = theme.surfaceMuted,
                    border = BorderStroke(1.dp, borderColor),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 6.dp)
                    ) {
                        IconButton(onClick = { onDial(phone) }, modifier = Modifier.size(30.dp)) {
                            Icon(
                                imageVector = AppIcons.PhoneCall,
                                contentDescription = "اتصال",
                                tint = theme.accent,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                            Text(
                                text = phone,
                                fontSize = (14 * fontScale).sp,
                                fontWeight = FontWeight.SemiBold,
                                color = theme.text,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.weight(1f)
                            )
                        }
                        IconButton(onClick = { onCopyPhone(phone) }, modifier = Modifier.size(30.dp)) {
                            Icon(
                                imageVector = AppIcons.DoubleSquareCopy,
                                contentDescription = "نسخ الرقم",
                                tint = theme.primaryStrong,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun GeoFilterDropdown(
    label: String,
    selected: String,
    options: List<String>,
    onSelect: (String) -> Unit
) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { expanded = !expanded }
    ) {
        OutlinedTextField(
            value = selected.ifBlank { "الكل" },
            onValueChange = {},
            readOnly = true,
            label = { Text(label, fontSize = 12.sp) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier
                .fillMaxWidth()
                .menuAnchor(MenuAnchorType.PrimaryNotEditable, enabled = true),
            shape = RoundedCornerShape(10.dp),
            singleLine = true
        )
        ExposedDropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false }
        ) {
            DropdownMenuItem(
                text = { Text("الكل") },
                onClick = {
                    onSelect("")
                    expanded = false
                }
            )
            options.forEach { opt ->
                DropdownMenuItem(
                    text = { Text(opt) },
                    onClick = {
                        onSelect(opt)
                        expanded = false
                    }
                )
            }
        }
    }
}

@Composable
private fun ContactDetailsDialog(
    contact: ContactEntity,
    isUserRole: Boolean,
    canDelete: Boolean,
    theme: AppThemeId,
    surfaceColor: Color,
    borderColor: Color,
    onDismiss: () -> Unit,
    onEdit: () -> Unit,
    onShareWhatsApp: () -> Unit,
    onExportSingle: () -> Unit,
    onDelete: () -> Unit,
    onCopyPhone: (String) -> Unit
) {
    val context = LocalContext.current
    val isAmanat = YemenData.isAmanatCapital(contact.governorate)
    val customFields = remember(contact.id, contact.customFieldsJson) {
        CustomFieldsHelper.parseJson(contact.customFieldsJson)
    }
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = surfaceColor,
            border = BorderStroke(1.dp, borderColor),
            modifier = Modifier
                .fillMaxWidth(0.94f)
                .heightIn(max = 680.dp)
                .navigationBarsPadding()
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 18.dp, vertical = 14.dp)
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(contact.name, fontSize = 19.sp, fontWeight = FontWeight.Bold, color = theme.text)
                        if (contact.batchNumber.isNotBlank()) {
                            Text("الدفعة ${contact.batchNumber}", fontSize = 12.sp, color = theme.primaryStrong, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    IconButton(onClick = onDismiss, modifier = Modifier.size(36.dp)) {
                        Icon(AppIcons.CloseX, "إغلاق")
                    }
                }

                HorizontalDivider(color = borderColor)

                Column(
                    modifier = Modifier
                        .padding(18.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    contact.phones.forEach { phone ->
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = theme.surfaceMuted,
                            border = BorderStroke(1.dp, borderColor),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)
                            ) {
                                IconButton(
                                    onClick = {
                                        context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phone")))
                                    },
                                    modifier = Modifier.size(30.dp)
                                ) {
                                    Icon(AppIcons.PhoneCall, "اتصال", tint = theme.accent, modifier = Modifier.size(18.dp))
                                }
                                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                    Text(phone, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = theme.text)
                                }
                                IconButton(onClick = { onCopyPhone(phone) }, modifier = Modifier.size(30.dp)) {
                                    Icon(AppIcons.DoubleSquareCopy, "نسخ", tint = theme.primaryStrong, modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                    }

                    val addrRows = buildList {
                        add("المحافظة" to contact.governorate)
                        add("المديرية" to contact.district)
                        if (isAmanat) {
                            add("الشارع" to contact.street)
                        } else {
                            add("العزلة / المنطقة" to contact.subDistrict)
                        }
                        add("القرية / الحي" to contact.village)
                    }.filter { it.second.isNotBlank() }

                    if (addrRows.isNotEmpty()) {
                        Text("العنوان الجغرافي", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = theme.primaryStrong)
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = theme.surfaceMuted,
                            border = BorderStroke(1.dp, borderColor),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                addrRows.forEach { (k, v) ->
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(k, fontSize = 12.sp, color = theme.textMuted)
                                        Text(v, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = theme.text)
                                    }
                                }
                            }
                        }
                    }

                    if (customFields.isNotEmpty()) {
                        Text("الحقول الإضافية", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = theme.primaryStrong)
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = theme.surfaceMuted,
                            border = BorderStroke(1.dp, borderColor),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                customFields.forEach { field ->
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.Top
                                    ) {
                                        Text(
                                            text = field.label,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = theme.textMuted,
                                            modifier = Modifier.padding(end = 8.dp)
                                        )
                                        Text(
                                            text = field.value.ifBlank { "—" },
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = theme.text,
                                            textAlign = TextAlign.End,
                                            modifier = Modifier.weight(1f, fill = false)
                                        )
                                    }
                                }
                            }
                        }
                    }

                    val socialItems = listOfNotNull(
                        contact.email.takeIf { it.isNotBlank() }?.let { Triple("البريد الإلكتروني", it, "mailto:$it") },
                        contact.whatsapp.takeIf { it.isNotBlank() }?.let {
                            val digits = it.filter { ch -> ch.isDigit() }
                            Triple("واتساب", it, if (digits.isNotEmpty()) "https://wa.me/$digits" else it)
                        },
                        contact.facebook.takeIf { it.isNotBlank() }?.let {
                            val url = if (it.startsWith("http")) it else "https://facebook.com/$it"
                            Triple("فيسبوك", it, url)
                        },
                        contact.instagram.takeIf { it.isNotBlank() }?.let {
                            val url = if (it.startsWith("http")) it else "https://instagram.com/${it.removePrefix("@")}"
                            Triple("إنستغرام", it, url)
                        }
                    )

                    if (socialItems.isNotEmpty()) {
                        Text("التواصل الإلكتروني", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = theme.primaryStrong)
                        socialItems.forEach { (label, display, url) ->
                            OutlinedButton(
                                onClick = {
                                    runCatching {
                                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                                    }
                                },
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("$label: $display", fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Button(
                            onClick = onShareWhatsApp,
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF004D46)),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text("واتساب", color = Color.White, fontSize = 12.sp)
                        }
                        OutlinedButton(onClick = onExportSingle, modifier = Modifier.weight(1f)) {
                            Text("تصدير", fontSize = 12.sp)
                        }
                        OutlinedButton(onClick = onEdit, modifier = Modifier.weight(1f)) {
                            Text(if (isUserRole) "طلب تعديل" else "تعديل", fontSize = 12.sp)
                        }
                    }

                    if (canDelete) {
                        TextButton(onClick = onDelete, modifier = Modifier.fillMaxWidth()) {
                            Text("نقل إلى سلة المحذوفات", color = Color(0xFFDC2626), fontSize = 13.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ContactEditorDialog(
    existing: ContactEntity?,
    isUserRole: Boolean,
    districts: List<DistrictEntity>,
    allContacts: List<ContactEntity>,
    geoNodes: List<GeoLocationEntity>,
    theme: AppThemeId,
    surfaceColor: Color,
    onDismiss: () -> Unit,
    onSave: (
        name: String,
        batchNumber: String,
        governorate: String,
        district: String,
        subDistrict: String,
        village: String,
        street: String,
        email: String,
        whatsapp: String,
        facebook: String,
        instagram: String,
        phones: List<String>,
        customFields: List<CustomFieldItem>
    ) -> Unit
) {
    var name by remember { mutableStateOf(existing?.name.orEmpty()) }
    var batch by remember { mutableStateOf(existing?.batchNumber ?: "41") }
    var governorate by remember { mutableStateOf(existing?.governorate.orEmpty()) }
    var district by remember { mutableStateOf(existing?.district.orEmpty()) }
    var subDistrict by remember {
        mutableStateOf(
            if (YemenData.isAmanatCapital(existing?.governorate.orEmpty())) "" else existing?.subDistrict.orEmpty()
        )
    }
    var village by remember { mutableStateOf(existing?.village.orEmpty()) }
    var street by remember {
        mutableStateOf(
            if (YemenData.isAmanatCapital(existing?.governorate.orEmpty())) existing?.street.orEmpty() else ""
        )
    }
    var email by remember { mutableStateOf(existing?.email.orEmpty()) }
    var whatsapp by remember { mutableStateOf(existing?.whatsapp.orEmpty()) }
    var facebook by remember { mutableStateOf(existing?.facebook.orEmpty()) }
    var instagram by remember { mutableStateOf(existing?.instagram.orEmpty()) }
    var showSocial by remember {
        mutableStateOf(
            listOf(email, whatsapp, facebook, instagram).any { it.isNotBlank() }
        )
    }
    val phones = remember {
        mutableStateListOf<String>().apply {
            val init = existing?.phones?.takeIf { it.isNotEmpty() } ?: listOf("")
            addAll(init)
        }
    }
    val customFields = remember(existing?.id, existing?.customFieldsJson) {
        mutableStateListOf<CustomFieldItem>().apply {
            addAll(CustomFieldsHelper.parseJson(existing?.customFieldsJson))
        }
    }
    var formError by remember { mutableStateOf<String?>(null) }
    val isAmanat = YemenData.isAmanatCapital(governorate)

    val govOptions = remember(districts, allContacts, geoNodes) {
        YemenData.getSelectableGovernorates(districts, allContacts, geoNodes)
    }
    val distOptions = remember(governorate, districts, allContacts, geoNodes) {
        YemenData.getDistrictsForLocation("", governorate, districts, allContacts, geoNodes)
    }
    val subDistOptions = remember(governorate, district, allContacts, geoNodes) {
        YemenData.getSubDistrictsForLocation("", governorate, district, geoNodes, allContacts)
    }
    val vilOptions = remember(governorate, district, subDistrict, allContacts, geoNodes) {
        YemenData.getVillagesForLocation("", governorate, district, subDistrict, geoNodes, allContacts)
    }
    val strOptions = remember(governorate, district, village, allContacts, geoNodes) {
        YemenData.getStreetsForLocation("", governorate, district, "", village, geoNodes, allContacts)
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = surfaceColor,
            modifier = Modifier
                .fillMaxWidth(0.95f)
                .heightIn(max = 720.dp)
                .imePadding()
                .navigationBarsPadding()
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 18.dp, vertical = 14.dp)
                ) {
                    Text(
                        text = when {
                            isUserRole && existing == null -> "اقتراح إضافة جهة اتصال"
                            isUserRole -> "طلب تعديل بيانات"
                            existing == null -> "إضافة جهة اتصال"
                            else -> "تعديل بيانات جهة الاتصال"
                        },
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        color = theme.primaryStrong,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = onDismiss, modifier = Modifier.size(36.dp)) {
                        Icon(AppIcons.CloseX, "إغلاق")
                    }
                }

                HorizontalDivider(color = theme.border)

                Column(
                    modifier = Modifier
                        .padding(18.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (isUserRole) {
                        Surface(
                            color = Color(0xFFFEF3C7),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = "سيتم إرسال الطلب للمراجعة والاعتماد من قِبل الإدارة.",
                                fontSize = 12.sp,
                                color = Color(0xFF92400E),
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }

                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text("الاسم الكامل *") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )

                    Text("أرقام الهاتف *", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = theme.text)
                    phones.forEachIndexed { idx, p ->
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            OutlinedTextField(
                                value = p,
                                onValueChange = { phones[idx] = it },
                                label = { Text("هاتف ${idx + 1}") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                                modifier = Modifier.weight(1f)
                            )
                            if (phones.size > 1) {
                                IconButton(onClick = { phones.removeAt(idx) }) {
                                    Icon(AppIcons.CloseX, "إزالة", tint = Color(0xFFDC2626), modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                    }
                    TextButton(onClick = { phones.add("") }) {
                        Text("+ إضافة رقم هاتف آخر", fontSize = 12.sp, color = theme.primaryStrong)
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("العنوان", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = theme.primaryStrong)
                        OutlinedButton(
                            onClick = {
                                if (customFields.size < 50) {
                                    customFields.add(CustomFieldItem("", ""))
                                    formError = null
                                }
                            },
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Icon(AppIcons.PlusAdd, null, tint = theme.primaryStrong, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("إضافة حقل", fontSize = 12.sp, color = theme.primaryStrong)
                        }
                    }

                    EditableCascadeComboField(
                        label = "المحافظة",
                        value = governorate,
                        options = govOptions,
                        onValueChange = { nextGov ->
                            governorate = nextGov
                            if (YemenData.isAmanatCapital(nextGov)) {
                                subDistrict = ""
                            } else {
                                street = ""
                            }
                            if (!YemenData.isDistrictValidForLocation("", nextGov, district, districts, allContacts, geoNodes)) {
                                district = ""
                                subDistrict = ""
                                village = ""
                                street = ""
                            }
                        }
                    )
                    EditableCascadeComboField(
                        label = if (governorate in YemenData.EXCEPTION_GOVERNORATES) "المحافظة / المدينة" else "المديرية",
                        value = district,
                        options = distOptions,
                        onValueChange = { nextDist ->
                            district = nextDist
                            if (!YemenData.isSubDistrictValidForLocation("", governorate, nextDist, subDistrict, geoNodes, allContacts)) {
                                subDistrict = ""
                                village = ""
                                street = ""
                            }
                        }
                    )
                    if (isAmanat) {
                        EditableCascadeComboField(
                            label = "الشارع (أمانة العاصمة)",
                            value = street,
                            options = strOptions,
                            onValueChange = { street = it }
                        )
                    } else {
                        EditableCascadeComboField(
                            label = "العزلة / المنطقة",
                            value = subDistrict,
                            options = subDistOptions,
                            onValueChange = { subDistrict = it }
                        )
                    }
                    EditableCascadeComboField(
                        label = "القرية / الحي",
                        value = village,
                        options = vilOptions,
                        onValueChange = { village = it }
                    )

                    if (customFields.isNotEmpty()) {
                        Column(
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            customFields.forEachIndexed { idx, field ->
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = theme.surfaceMuted,
                                    border = BorderStroke(1.dp, theme.border),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        modifier = Modifier.padding(8.dp)
                                    ) {
                                        Column(
                                            modifier = Modifier.weight(1f),
                                            verticalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            OutlinedTextField(
                                                value = field.label,
                                                onValueChange = { nextLabel ->
                                                    customFields[idx] = field.copy(label = nextLabel.take(120))
                                                    formError = null
                                                },
                                                label = { Text("اسم الحقل *", fontSize = 11.sp) },
                                                singleLine = true,
                                                modifier = Modifier.fillMaxWidth()
                                            )
                                            OutlinedTextField(
                                                value = field.value,
                                                onValueChange = { nextVal ->
                                                    customFields[idx] = field.copy(value = nextVal.take(500))
                                                    formError = null
                                                },
                                                label = { Text("قيمة الحقل", fontSize = 11.sp) },
                                                singleLine = false,
                                                maxLines = 3,
                                                modifier = Modifier.fillMaxWidth()
                                            )
                                        }
                                        IconButton(
                                            onClick = {
                                                customFields.removeAt(idx)
                                                formError = null
                                            }
                                        ) {
                                            Icon(
                                                imageVector = AppIcons.TrashDelete,
                                                contentDescription = "حذف الحقل",
                                                tint = Color(0xFFDC2626),
                                                modifier = Modifier.size(20.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    OutlinedTextField(
                        value = batch,
                        onValueChange = { batch = it },
                        label = { Text("رقم الدفعة") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )

                    TextButton(onClick = { showSocial = !showSocial }) {
                        Text(
                            if (showSocial) "إخفاء حقول التواصل الاختيارية" else "+ إضافة البريد / واتساب / فيسبوك / إنستغرام",
                            fontSize = 12.sp,
                            color = theme.primaryStrong
                        )
                    }

                    AnimatedVisibility(visible = showSocial) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = email,
                                onValueChange = { email = it },
                                label = { Text("البريد الإلكتروني") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                                modifier = Modifier.fillMaxWidth()
                            )
                            OutlinedTextField(
                                value = whatsapp,
                                onValueChange = { whatsapp = it },
                                label = { Text("واتساب") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            OutlinedTextField(
                                value = facebook,
                                onValueChange = { facebook = it },
                                label = { Text("فيسبوك") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            OutlinedTextField(
                                value = instagram,
                                onValueChange = { instagram = it },
                                label = { Text("إنستغرام") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }

                    if (!formError.isNullOrBlank()) {
                        Text(formError.orEmpty(), color = Color(0xFFDC2626), fontSize = 12.sp)
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(onClick = onDismiss, modifier = Modifier.weight(1f)) {
                            Text("إلغاء")
                        }
                        Button(
                            colors = ButtonDefaults.buttonColors(containerColor = theme.primaryStrong),
                            onClick = {
                                val cleanName = name.trim()
                                val cleanPhones = phones.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
                                if (cleanName.isEmpty()) {
                                    formError = "الاسم مطلوب."
                                    return@Button
                                }
                                if (cleanPhones.isEmpty()) {
                                    formError = "أدخل رقم هاتف واحداً على الأقل."
                                    return@Button
                                }
                                val missingLabelWithValue = customFields.any {
                                    it.label.trim().isEmpty() && it.value.trim().isNotEmpty()
                                }
                                if (missingLabelWithValue) {
                                    formError = "يرجى إدخال اسم الحقل الإضافي أو حذف الصف غير المكتمل."
                                    return@Button
                                }
                                val seenLabels = mutableMapOf<String, String>()
                                val dupLabels = mutableListOf<String>()
                                customFields.forEach { cf ->
                                    val cleanLabel = cf.label.trim()
                                    if (cleanLabel.isNotEmpty()) {
                                        val normKey = CustomFieldsHelper.normalizeLabelKey(cleanLabel)
                                        if (seenLabels.containsKey(normKey)) {
                                            dupLabels.add(cleanLabel)
                                        } else {
                                            seenLabels[normKey] = cleanLabel
                                        }
                                    }
                                }
                                if (dupLabels.isNotEmpty()) {
                                    formError = "يوجد تكرار في أسماء الحقول الإضافية: ${dupLabels.distinct().joinToString("، ")}"
                                    return@Button
                                }
                                val sanitizedCustomFields = CustomFieldsHelper.sanitize(customFields)
                                onSave(
                                    cleanName,
                                    batch.trim().ifEmpty { "41" },
                                    governorate.trim(),
                                    district.trim(),
                                    if (isAmanat) "" else subDistrict.trim(),
                                    village.trim(),
                                    if (isAmanat) street.trim() else "",
                                    email.trim(),
                                    whatsapp.trim(),
                                    facebook.trim(),
                                    instagram.trim(),
                                    cleanPhones,
                                    sanitizedCustomFields
                                )
                            },
                            modifier = Modifier.weight(1f)
                        ) {
                            Text(if (isUserRole) "إرسال الطلب" else "حفظ", color = Color.White)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EditableCascadeComboField(
    label: String,
    value: String,
    options: List<String>,
    onValueChange: (String) -> Unit
) {
    var expanded by remember { mutableStateOf(false) }
    val filteredOptions = remember(value, options) {
        val norm = YemenData.normalizeArabic(value)
        if (norm.isEmpty()) options.take(40)
        else options.filter { YemenData.normalizeArabic(it).contains(norm) }.take(40)
    }

    ExposedDropdownMenuBox(
        expanded = expanded && filteredOptions.isNotEmpty(),
        onExpandedChange = { expanded = !expanded }
    ) {
        OutlinedTextField(
            value = value,
            onValueChange = {
                onValueChange(it)
                expanded = true
            },
            label = { Text(label, fontSize = 12.sp) },
            trailingIcon = {
                if (options.isNotEmpty()) {
                    ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded)
                }
            },
            singleLine = true,
            modifier = Modifier
                .fillMaxWidth()
                .menuAnchor(MenuAnchorType.PrimaryEditable, enabled = true)
        )
        if (filteredOptions.isNotEmpty()) {
            ExposedDropdownMenu(
                expanded = expanded,
                onDismissRequest = { expanded = false }
            ) {
                filteredOptions.forEach { option ->
                    DropdownMenuItem(
                        text = { Text(option, fontSize = 13.sp) },
                        onClick = {
                            onValueChange(option)
                            expanded = false
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun ThemePickerDialog(
    currentTheme: AppThemeId,
    highContrast: Boolean,
    onSelectTheme: (AppThemeId) -> Unit,
    onToggleContrast: () -> Unit,
    onDismiss: () -> Unit
) {
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = currentTheme.surface,
            border = BorderStroke(1.dp, currentTheme.border),
            modifier = Modifier
                .fillMaxWidth(0.92f)
                .heightIn(max = 660.dp)
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 18.dp, vertical = 14.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "المظهر والألوان",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        color = currentTheme.text,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = onDismiss, modifier = Modifier.size(36.dp)) {
                        Icon(AppIcons.CloseX, "إغلاق")
                    }
                }

                HorizontalDivider(color = currentTheme.border)

                Column(
                    modifier = Modifier
                        .padding(18.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {

                // Expanding Cards: ONLY the selected card expands to reveal swatches & contrast toggle
                AppThemeId.entries.forEach { t ->
                    val selected = t == currentTheme
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = t.bg,
                        border = BorderStroke(if (selected) 2.dp else 1.dp, if (selected) t.primaryStrong else t.border),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onSelectTheme(t) }
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(t.nameAr, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = t.text)
                                    Text(t.descAr, fontSize = 11.sp, color = t.textMuted)
                                }
                                if (selected) {
                                    Surface(shape = CircleShape, color = t.primaryStrong, modifier = Modifier.size(24.dp)) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Icon(AppIcons.CheckMark, null, tint = Color.White, modifier = Modifier.size(14.dp))
                                        }
                                    }
                                }
                            }

                            AnimatedVisibility(visible = selected) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        listOf(t.bg, t.surface, t.primary, t.primaryStrong, t.accent).forEach { swatch ->
                                            Box(
                                                modifier = Modifier
                                                    .size(20.dp)
                                                    .clip(CircleShape)
                                                    .background(swatch)
                                                    .border(1.dp, t.border, CircleShape)
                                            )
                                        }
                                    }

                                    OutlinedButton(
                                        onClick = onToggleContrast,
                                        border = BorderStroke(1.dp, if (highContrast) t.primaryStrong else t.border),
                                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                                    ) {
                                        Icon(AppIcons.EyeContrast, null, tint = t.primaryStrong, modifier = Modifier.size(15.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text(
                                            text = if (highContrast) "تباين عالٍ: مفعل" else "تباين",
                                            fontSize = 11.sp,
                                            color = t.text
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                }
            }
        }
    }
}

@Composable
private fun ChangeRequestsDialog(
    requests: List<ChangeRequestEntity>,
    isAdmin: Boolean,
    theme: AppThemeId,
    surfaceColor: Color,
    borderColor: Color,
    onReview: (ChangeRequestEntity, String, String) -> Unit,
    onDismiss: () -> Unit
) {
    var statusFilter by remember { mutableStateOf("all") }
    var reviewNote by remember { mutableStateOf("") }
    val filtered = remember(requests, statusFilter) {
        if (statusFilter == "all") requests else requests.filter { it.status == statusFilter }
    }
    val fmt = remember { SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = surfaceColor,
            border = BorderStroke(1.dp, borderColor),
            modifier = Modifier
                .fillMaxWidth(0.94f)
                .heightIn(max = 700.dp)
                .imePadding()
                .navigationBarsPadding()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("طلبات تعديل البيانات", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = theme.text)
                    IconButton(onClick = onDismiss) { Icon(AppIcons.CloseX, "إغلاق") }
                }

                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    listOf(
                        "all" to "الكل (${requests.size})",
                        "pending" to "قيد الانتظار (${requests.count { it.status == "pending" }})",
                        "approved" to "معتمد",
                        "rejected" to "مرفوض"
                    ).forEach { (key, label) ->
                        FilterChip(
                            selected = statusFilter == key,
                            onClick = { statusFilter = key },
                            label = { Text(label, fontSize = 11.sp) }
                        )
                    }
                }

                if (isAdmin) {
                    OutlinedTextField(
                        value = reviewNote,
                        onValueChange = { reviewNote = it },
                        label = { Text("ملاحظة المراجعة (اختياري)", fontSize = 12.sp) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                LazyColumn(
                    modifier = Modifier.weight(1f, fill = false).heightIn(max = 460.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(filtered, key = { it.id }) { req ->
                        val parsed = remember(req.id, req.proposedJson) {
                            runCatching { JSONObject(req.proposedJson) }.getOrNull() ?: JSONObject()
                        }
                        val proposedName = parsed.optString("name", "").ifBlank { "بدون اسم" }
                        val proposedPhones = remember(req.id, req.proposedJson) {
                            val arr = parsed.optJSONArray("phones") ?: JSONArray()
                            List(arr.length()) { idx -> arr.optString(idx, "").trim() }.filter { it.isNotEmpty() }
                        }
                        val pGov = parsed.optString("governorate", "").trim()
                        val pDist = parsed.optString("district", "").trim()
                        val pSlot3 = if (YemenData.isAmanatCapital(pGov)) {
                            parsed.optString("street", "").trim()
                        } else {
                            parsed.optString("subDistrict", "").trim()
                        }
                        val pVil = parsed.optString("village", "").trim()
                        val pCustomFields = remember(req.id, req.proposedJson) {
                            CustomFieldsHelper.fromJsonArray(parsed.optJSONArray("customFields"))
                        }
                        val addr = listOf(pGov, pDist, pSlot3, pVil)
                            .filter { it.isNotBlank() }
                            .joinToString(" - ")

                        val statusBadge = when (req.status) {
                            "approved" -> Triple("معتمد", Color(0xFFDCFCE7), Color(0xFF166534))
                            "rejected" -> Triple("مرفوض", Color(0xFFFEE2E2), Color(0xFF991B1B))
                            else -> Triple("قيد الانتظار", Color(0xFFFEF3C7), Color(0xFF92400E))
                        }
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = theme.surfaceMuted,
                            border = BorderStroke(1.dp, borderColor),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = if (req.requestType == "create") "طلب إضافة: $proposedName" else "طلب تعديل: $proposedName",
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 14.sp,
                                        color = theme.text,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Surface(shape = RoundedCornerShape(8.dp), color = statusBadge.second) {
                                        Text(
                                            text = statusBadge.first,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = statusBadge.third,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                        )
                                    }
                                }

                                Text(
                                    text = "المُقدِّم: ${req.requesterName.ifBlank { req.requesterEmail }} • ${fmt.format(Date(req.createdAt))}",
                                    fontSize = 11.sp,
                                    color = theme.textMuted
                                )
                                if (proposedPhones.isNotEmpty()) {
                                    Text("الهواتف: ${proposedPhones.joinToString(" | ")}", fontSize = 12.sp, color = theme.text)
                                }
                                if (addr.isNotBlank()) {
                                    Text("العنوان: $addr", fontSize = 12.sp, color = theme.textMuted)
                                }
                                if (pCustomFields.isNotEmpty()) {
                                    Text(
                                        text = "الحقول الإضافية: ${pCustomFields.joinToString(" • ") { "${it.label}: ${it.value}" }}",
                                        fontSize = 11.sp,
                                        color = theme.textMuted
                                    )
                                }
                                if (req.reviewNote.isNotBlank()) {
                                    Text("ملاحظة المراجع: ${req.reviewNote}", fontSize = 11.sp, color = theme.primaryStrong)
                                }

                                if (isAdmin && req.status == "pending") {
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Button(
                                            onClick = { onReview(req, "approved", reviewNote.trim()) },
                                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF009B72)),
                                            modifier = Modifier.weight(1f)
                                        ) {
                                            Text("اعتماد", color = Color.White, fontSize = 12.sp)
                                        }
                                        OutlinedButton(
                                            onClick = { onReview(req, "rejected", reviewNote.trim()) },
                                            border = BorderStroke(1.dp, Color(0xFFDC2626)),
                                            modifier = Modifier.weight(1f)
                                        ) {
                                            Text("رفض", color = Color(0xFFDC2626), fontSize = 12.sp)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AppUpdateNoticeDialog(
    config: AppUpdateConfig,
    evaluation: UpdateEvaluation,
    downloadProgress: Int?,
    downloadError: String?,
    theme: AppThemeId,
    surfaceColor: Color,
    borderColor: Color,
    onDownloadAndInstall: () -> Unit,
    onDismissOptional: () -> Unit,
    onClosePreviewOnly: () -> Unit
) {
    val isDownloading = downloadProgress != null
    Dialog(
        onDismissRequest = {
            if (!evaluation.isMandatory && !isDownloading) {
                onClosePreviewOnly()
            }
        },
        properties = DialogProperties(
            dismissOnBackPress = !evaluation.isMandatory && !isDownloading,
            dismissOnClickOutside = !evaluation.isMandatory && !isDownloading,
            usePlatformDefaultWidth = false
        )
    ) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = surfaceColor,
            border = BorderStroke(1.dp, if (evaluation.isMandatory) Color(0xFFFCA5A5) else borderColor),
            modifier = Modifier
                .fillMaxWidth(0.93f)
                .heightIn(max = 660.dp)
                .navigationBarsPadding()
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 18.dp, vertical = 14.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = if (evaluation.isMandatory) "تحديث إلزامي للتطبيق" else "تحديث متاح للتطبيق",
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (evaluation.isMandatory) Color(0xFFB91C1C) else theme.primaryStrong
                        )
                        Text(
                            text = "الحالي: ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE}) • الجديد: ${config.versionName} (${config.versionCode})",
                            fontSize = 12.sp,
                            color = theme.textMuted
                        )
                    }
                    if (!evaluation.isMandatory && !isDownloading) {
                        IconButton(onClick = onClosePreviewOnly, modifier = Modifier.size(36.dp)) {
                            Icon(AppIcons.CloseX, contentDescription = "إغلاق")
                        }
                    }
                }

                HorizontalDivider(color = borderColor)

                Column(
                    modifier = Modifier
                        .padding(18.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {

                if (evaluation.reason.isNotBlank()) {
                    Surface(
                        color = if (evaluation.isMandatory) Color(0xFFFEF2F2) else theme.surfaceMuted,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = evaluation.reason,
                            fontSize = 12.sp,
                            color = if (evaluation.isMandatory) Color(0xFF991B1B) else theme.text,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }

                if (config.changelog.isNotBlank()) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("ما الجديد في هذا الإصدار:", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = theme.text)
                        Surface(
                            color = theme.surfaceMuted,
                            border = BorderStroke(1.dp, borderColor),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = config.changelog,
                                fontSize = 12.sp,
                                color = theme.text,
                                lineHeight = 19.sp,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }
                }

                if (config.sha256.isNotBlank()) {
                    Text(
                        text = "التحقق الأمني (SHA-256): ${config.sha256.take(16)}...${config.sha256.takeLast(8)}",
                        fontSize = 11.sp,
                        color = theme.textMuted
                    )
                }

                if (isDownloading) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        LinearProgressIndicator(
                            progress = { ((downloadProgress ?: 0).coerceIn(0, 100)) / 100f },
                            modifier = Modifier.fillMaxWidth(),
                            color = theme.primaryStrong
                        )
                        Text(
                            text = "جاري التنزيل والتحقق من SHA-256 والتوقيع... ${downloadProgress ?: 0}%",
                            fontSize = 12.sp,
                            color = theme.primaryStrong,
                            fontWeight = FontWeight.Medium
                        )
                    }
                }

                if (!downloadError.isNullOrBlank()) {
                    Surface(
                        color = Color(0xFFFEE2E2),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = downloadError,
                            fontSize = 12.sp,
                            color = Color(0xFF991B1B),
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (!evaluation.isMandatory && !isDownloading) {
                        OutlinedButton(
                            onClick = onDismissOptional,
                            modifier = Modifier.weight(1f)
                        ) {
                            Text("لاحقاً", fontSize = 13.sp)
                        }
                    }
                    Button(
                        onClick = onDownloadAndInstall,
                        enabled = !isDownloading && config.apkUrl.isNotBlank(),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (evaluation.isMandatory) Color(0xFFDC2626) else theme.primaryStrong
                        ),
                        modifier = Modifier.weight(1.4f)
                    ) {
                        Text(
                            text = if (isDownloading) "جاري التحقق..." else "تنزيل وتثبيت التحديث",
                            color = Color.White,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
            }
        }
    }
}

@Composable
private fun SuperAdminAppUpdateDialog(
    current: AppUpdateConfig?,
    isPublishing: Boolean,
    theme: AppThemeId,
    surfaceColor: Color,
    borderColor: Color,
    onPublish: (
        versionName: String,
        versionCode: Int,
        apkUrl: String,
        sha256: String,
        changelog: String,
        updateType: String,
        minSupportedVersionCode: Int,
        isActive: Boolean,
        onDone: (Result<AppUpdateConfig>) -> Unit
    ) -> Unit,
    onDeactivate: (onDone: (Result<AppUpdateConfig>) -> Unit) -> Unit,
    onDismiss: () -> Unit
) {
    var versionName by remember(current) { mutableStateOf(current?.versionName ?: "2.0.1") }
    var versionCodeStr by remember(current) {
        mutableStateOf(((current?.versionCode ?: BuildConfig.VERSION_CODE).coerceAtLeast(BuildConfig.VERSION_CODE) + if (current == null) 1 else 0).toString())
    }
    var minSupportedStr by remember(current) {
        mutableStateOf((current?.minSupportedVersionCode ?: 1).toString())
    }
    var apkUrl by remember(current) { mutableStateOf(current?.apkUrl ?: "") }
    var sha256 by remember(current) { mutableStateOf(current?.sha256 ?: "") }
    var changelog by remember(current) { mutableStateOf(current?.changelog ?: "") }
    var updateType by remember(current) { mutableStateOf(current?.updateType ?: "optional") }
    var isActive by remember(current) { mutableStateOf(current?.isActive ?: true) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    Dialog(
        onDismissRequest = { if (!isPublishing) onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = surfaceColor,
            border = BorderStroke(1.dp, borderColor),
            modifier = Modifier
                .fillMaxWidth(0.95f)
                .heightIn(max = 700.dp)
                .imePadding()
                .navigationBarsPadding()
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "إدارة تحديثات التطبيق المركزية",
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        color = theme.text,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = { if (!isPublishing) onDismiss() }, modifier = Modifier.size(36.dp)) {
                        Icon(AppIcons.CloseX, "إغلاق")
                    }
                }

                HorizontalDivider(color = borderColor)

                Column(
                    modifier = Modifier
                        .padding(16.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {

                Text(
                    text = "يُحفظ في Firestore (public_config/app_update) ويصل تلقائياً لجميع المستخدمين.",
                    fontSize = 11.sp,
                    color = theme.textMuted
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = versionName,
                        onValueChange = { versionName = it },
                        label = { Text("رقم الإصدار (versionName)", fontSize = 11.sp) },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = versionCodeStr,
                        onValueChange = { versionCodeStr = it.filter { ch -> ch.isDigit() } },
                        label = { Text("versionCode", fontSize = 11.sp) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.weight(0.8f)
                    )
                }

                OutlinedTextField(
                    value = minSupportedStr,
                    onValueChange = { minSupportedStr = it.filter { ch -> ch.isDigit() } },
                    label = { Text("الحد الأدنى المدعوم (minSupportedVersionCode)", fontSize = 11.sp) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = apkUrl,
                    onValueChange = { apkUrl = it },
                    label = { Text("رابط APK المباشر (HTTPS فقط)", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = sha256,
                    onValueChange = { sha256 = it.trim() },
                    label = { Text("بصمة SHA-256 (64 محرف hex)", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = updateType == "optional",
                        onClick = { updateType = "optional" },
                        label = { Text("تحديث اختياري", fontSize = 12.sp) },
                        modifier = Modifier.weight(1f)
                    )
                    FilterChip(
                        selected = updateType == "mandatory",
                        onClick = { updateType = "mandatory" },
                        label = { Text("تحديث إلزامي", fontSize = 12.sp) },
                        modifier = Modifier.weight(1f)
                    )
                }

                OutlinedTextField(
                    value = changelog,
                    onValueChange = { changelog = it },
                    label = { Text("وصف التحديث والتغييرات الجديدة", fontSize = 12.sp) },
                    minLines = 3,
                    maxLines = 5,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("تفعيل إشعار التحديث للمستخدمين", fontSize = 13.sp, color = theme.text)
                    Switch(checked = isActive, onCheckedChange = { isActive = it })
                }

                if (!errorMsg.isNullOrBlank()) {
                    Surface(
                        color = Color(0xFFFEE2E2),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(errorMsg.orEmpty(), color = Color(0xFF991B1B), fontSize = 12.sp, modifier = Modifier.padding(10.dp))
                    }
                }

                if (current != null && current.isActive) {
                    OutlinedButton(
                        enabled = !isPublishing,
                        border = BorderStroke(1.dp, Color(0xFFDC2626)),
                        onClick = {
                            errorMsg = null
                            onDeactivate { res ->
                                res.onSuccess { onDismiss() }
                                res.onFailure { errorMsg = it.message ?: "تعذر إيقاف التحديث" }
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("إيقاف إشعار التحديث الحالي", color = Color(0xFFDC2626), fontSize = 12.sp)
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        enabled = !isPublishing,
                        onClick = onDismiss,
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("إلغاء")
                    }
                    Button(
                        enabled = !isPublishing,
                        colors = ButtonDefaults.buttonColors(containerColor = theme.primaryStrong),
                        onClick = {
                            val vc = versionCodeStr.toIntOrNull() ?: 0
                            val minVc = (minSupportedStr.toIntOrNull() ?: 1).coerceIn(1, vc.coerceAtLeast(1))
                            errorMsg = null
                            onPublish(
                                versionName,
                                vc,
                                apkUrl,
                                sha256,
                                changelog,
                                updateType,
                                minVc,
                                isActive
                            ) { res ->
                                res.onSuccess { onDismiss() }
                                res.onFailure { errorMsg = it.message ?: "تعذر حفظ ونشر التحديث" }
                            }
                        },
                        modifier = Modifier.weight(1.4f)
                    ) {
                        Text(if (isPublishing) "جاري النشر..." else "حفظ ونشر التحديث", color = Color.White)
                    }
                }
            }
            }
        }
    }
}

private fun copyToClipboard(context: Context, text: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    cm.setPrimaryClip(ClipData.newPlainText("phone", text))
}
