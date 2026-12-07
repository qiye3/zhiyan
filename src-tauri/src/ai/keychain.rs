use std::ffi::c_void;

const SERVICE: &str = "local.zhiyan.knowledge.ai";

#[cfg(target_os = "macos")]
#[link(name = "Security", kind = "framework")]
extern "C" {
    fn SecKeychainFindGenericPassword(
        keychain: *const c_void,
        service_len: u32,
        service: *const u8,
        account_len: u32,
        account: *const u8,
        length: *mut u32,
        data: *mut *mut c_void,
        item: *mut *mut c_void,
    ) -> i32;
    fn SecKeychainAddGenericPassword(
        keychain: *const c_void,
        service_len: u32,
        service: *const u8,
        account_len: u32,
        account: *const u8,
        length: u32,
        data: *const u8,
        item: *mut *mut c_void,
    ) -> i32;
    fn SecKeychainItemModifyAttributesAndData(
        item: *const c_void,
        attributes: *const c_void,
        length: u32,
        data: *const u8,
    ) -> i32;
    fn SecKeychainItemDelete(item: *const c_void) -> i32;
    fn SecKeychainItemFreeContent(attributes: *const c_void, data: *mut c_void) -> i32;
}

#[cfg(target_os = "macos")]
#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(value: *const c_void);
}

#[cfg(target_os = "macos")]
pub fn read(account: &str) -> Result<Option<String>, String> {
    let mut length = 0;
    let mut data = std::ptr::null_mut();
    let status = unsafe {
        SecKeychainFindGenericPassword(
            std::ptr::null(),
            SERVICE.len() as u32,
            SERVICE.as_ptr(),
            account.len() as u32,
            account.as_ptr(),
            &mut length,
            &mut data,
            std::ptr::null_mut(),
        )
    };
    if status == -25300 {
        return Ok(None);
    }
    check(status)?;
    let bytes = unsafe { std::slice::from_raw_parts(data.cast::<u8>(), length as usize) };
    let value = String::from_utf8(bytes.to_vec()).map_err(|error| error.to_string());
    unsafe {
        SecKeychainItemFreeContent(std::ptr::null(), data);
    }
    value.map(Some)
}

#[cfg(target_os = "macos")]
pub fn save(account: &str, secret: &str) -> Result<(), String> {
    let mut item = std::ptr::null_mut();
    let found = unsafe {
        SecKeychainFindGenericPassword(
            std::ptr::null(),
            SERVICE.len() as u32,
            SERVICE.as_ptr(),
            account.len() as u32,
            account.as_ptr(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut item,
        )
    };
    let status = if found == -25300 {
        if secret.is_empty() {
            return Ok(());
        }
        unsafe {
            SecKeychainAddGenericPassword(
                std::ptr::null(),
                SERVICE.len() as u32,
                SERVICE.as_ptr(),
                account.len() as u32,
                account.as_ptr(),
                secret.len() as u32,
                secret.as_ptr(),
                std::ptr::null_mut(),
            )
        }
    } else {
        check(found)?;
        let status = unsafe {
            if secret.is_empty() {
                SecKeychainItemDelete(item)
            } else {
                SecKeychainItemModifyAttributesAndData(
                    item,
                    std::ptr::null(),
                    secret.len() as u32,
                    secret.as_ptr(),
                )
            }
        };
        unsafe {
            CFRelease(item);
        }
        status
    };
    check(status)
}

fn check(status: i32) -> Result<(), String> {
    if status == 0 {
        Ok(())
    } else {
        Err(format!("无法访问 macOS 钥匙串（{status}）"))
    }
}
