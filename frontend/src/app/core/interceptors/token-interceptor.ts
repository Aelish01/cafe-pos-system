import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { from, switchMap } from 'rxjs';
import { OfflineDeviceService } from '../services/offline-device';

export const tokenInterceptor: HttpInterceptorFn = (req, next) => {
  const token = localStorage.getItem('token');
  
  if (token) {
    const clonedReq = req.clone({
      headers: req.headers.set('Authorization', `Bearer ${token}`)
    });
    if (localStorage.getItem('offlineSession') !== 'true') return next(clonedReq);
    return from(inject(OfflineDeviceService).signRequest(req.method, req.urlWithParams)).pipe(
      switchMap(signature => next(clonedReq.clone({
        setHeaders: {
          'X-Device-Id': signature.deviceId,
          'X-Device-Timestamp': signature.timestamp,
          'X-Device-Signature': signature.signature
        }
      })))
    );
  }
  
  return next(req);
};
