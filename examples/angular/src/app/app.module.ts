import { BrowserModule } from '@angular/platform-browser';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgPipesModule } from 'ngx-pipes';

import { AppComponent } from './app.component';
import { GunDb } from 'app/gun.service';

@NgModule({
  declarations: [
    AppComponent
  ],
  imports: [
    BrowserModule,
    FormsModule,
    NgPipesModule
  ],
  providers: [GunDb],
  bootstrap: [AppComponent]
})
export class AppModule { }
